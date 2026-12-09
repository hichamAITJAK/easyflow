<?php

namespace App\Services\Operations\AccountManagers;

use App\Enums\UserRole;
use App\Models\AccountManagerLedgerEntry;
use App\Models\Business;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Everything about account managers that is not a screen: which
 * businesses each one holds, which one he has open, and the ledger of
 * what the platform owes him.
 */
class AccountManagerService
{
    /**
     * Replace the businesses a manager holds, each with its commission
     * per delivered order. A business held by another manager is refused
     * rather than taken: a business has one account manager.
     *
     * @param  array<int, float|null>  $commissions  business id => amount per delivered order
     */
    public function assign(User $manager, array $commissions): void
    {
        $this->assertManager($manager);

        DB::transaction(function () use ($manager, $commissions) {
            $taken = Business::whereIn('id', array_keys($commissions))
                ->whereNotNull('account_manager_id')
                ->where('account_manager_id', '!=', $manager->id)
                ->pluck('name');

            if ($taken->isNotEmpty()) {
                throw new InvalidArgumentException(__(':business already has an account manager.', ['business' => $taken->first()]));
            }

            Business::where('account_manager_id', $manager->id)
                ->whereNotIn('id', array_keys($commissions))
                ->update(['account_manager_id' => null, 'account_manager_commission' => null]);

            foreach ($commissions as $businessId => $commission) {
                Business::whereKey($businessId)->update([
                    'account_manager_id' => $manager->id,
                    'account_manager_commission' => $commission,
                ]);
            }

            // A business taken away is closed if he had it open.
            if ($manager->active_business_id !== null && ! array_key_exists($manager->active_business_id, $commissions)) {
                $manager->forceFill(['active_business_id' => null])->save();
            }
        });
    }

    /**
     * Open one of his businesses: from here on he works in it as its admin.
     */
    public function open(User $manager, Business $business): void
    {
        $this->assertManager($manager);

        if ($business->account_manager_id !== $manager->id) {
            throw new InvalidArgumentException(__('This business is not assigned to you.'));
        }

        $manager->forceFill(['active_business_id' => $business->id])->save();
    }

    /**
     * Whether the business he has open is still his. Checked on every
     * request, so a business taken away closes at once.
     */
    public function holdsActiveBusiness(User $manager): bool
    {
        return $manager->active_business_id !== null
            && Business::whereKey($manager->active_business_id)
                ->where('account_manager_id', $manager->id)
                ->exists();
    }

    /**
     * An order was delivered: its business's account manager earns that
     * business's rate, once. Never for a test order, never without a
     * manager or a rate, never when he is paid a salary only. The rate of
     * that day is written down, so a later change touches future orders
     * only, and a business moved to another manager leaves the first what
     * he earned.
     */
    public function payOnDelivered(Order $order): void
    {
        if ($order->is_test) {
            return;
        }

        $business = Business::find($order->business_id, ['id', 'account_manager_id', 'account_manager_commission']);
        $amount = (float) ($business?->account_manager_commission ?? 0);

        if ($business === null || $business->account_manager_id === null || $amount <= 0) {
            return;
        }

        $manager = User::withoutGlobalScope(BusinessScope::class)
            ->with('accountManagerProfile')
            ->find($business->account_manager_id);

        if ($manager === null || $manager->accountManagerProfile?->payment_mode->paysCommission() !== true) {
            return;
        }

        DB::transaction(function () use ($order, $business, $manager, $amount) {
            // Already holding a commission on this order (delivered twice
            // by a courier's repeated report): nothing more to pay.
            if ($this->heldOn($order->id) > 0) {
                return;
            }

            AccountManagerLedgerEntry::create([
                'account_manager_id' => $manager->id,
                'business_id' => $business->id,
                'order_id' => $order->id,
                'entry_type' => AccountManagerLedgerEntry::COMMISSION,
                'amount' => $amount,
            ]);
        });
    }

    /**
     * A delivered order came back: whoever earned its commission gives
     * it back. Written as its own negative line, so a commission already
     * paid out is recovered from his next payout instead of vanishing.
     */
    public function reverseOnReturn(Order $order): void
    {
        DB::transaction(function () use ($order) {
            $held = AccountManagerLedgerEntry::where('order_id', $order->id)
                ->selectRaw('account_manager_id, business_id, sum(amount) as held')
                ->groupBy('account_manager_id', 'business_id')
                ->get();

            foreach ($held as $row) {
                if ((float) $row->held <= 0) {
                    continue;
                }

                AccountManagerLedgerEntry::create([
                    'account_manager_id' => $row->account_manager_id,
                    'business_id' => $row->business_id,
                    'order_id' => $order->id,
                    'entry_type' => AccountManagerLedgerEntry::REVERSAL,
                    'amount' => -1 * (float) $row->held,
                ]);
            }
        });
    }

    /**
     * What the platform still owes him: every line not yet paid out.
     */
    public function owed(User $manager): float
    {
        return round((float) AccountManagerLedgerEntry::where('account_manager_id', $manager->id)
            ->whereNull('paid_at')
            ->sum('amount'), 2);
    }

    /**
     * Settle everything owed to him as of now. Returns the amount paid.
     */
    public function payOut(User $manager): float
    {
        return DB::transaction(function () use ($manager) {
            $owed = $this->owed($manager);

            AccountManagerLedgerEntry::where('account_manager_id', $manager->id)
                ->whereNull('paid_at')
                ->update(['paid_at' => now()]);

            return $owed;
        });
    }

    /**
     * Record a salary paid to him: a line already settled, kept so his
     * own page shows it beside his commissions.
     */
    public function recordSalary(User $manager, float $amount, ?string $note = null): void
    {
        $this->assertManager($manager);

        AccountManagerLedgerEntry::create([
            'account_manager_id' => $manager->id,
            'entry_type' => AccountManagerLedgerEntry::SALARY,
            'amount' => $amount,
            'note' => $note,
            'paid_at' => now(),
        ]);
    }

    /** Net commission currently held on one order, across managers. */
    private function heldOn(int $orderId): float
    {
        return (float) AccountManagerLedgerEntry::where('order_id', $orderId)->sum('amount');
    }

    private function assertManager(User $user): void
    {
        if ($user->role !== UserRole::ACCOUNT_MANAGER) {
            throw new InvalidArgumentException('Not an account manager.');
        }
    }
}
