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
 * Everything about account managers and fulfilment managers that is not a
 * screen: which businesses each one holds, which one he has open, and the
 * ledger of what the platform owes him. Both roles work the same way,
 * each on his own pair of businesses columns (UserRole::portfolioColumns),
 * and share the profile and ledger tables.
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
        [$holder, $rate] = $this->columns($manager);

        DB::transaction(function () use ($manager, $commissions, $holder, $rate) {
            $taken = Business::whereIn('id', array_keys($commissions))
                ->whereNotNull($holder)
                ->where($holder, '!=', $manager->id)
                ->pluck('name');

            if ($taken->isNotEmpty()) {
                throw new InvalidArgumentException(self::takenMessage($manager->role, $taken->first()));
            }

            Business::where($holder, $manager->id)
                ->whereNotIn('id', array_keys($commissions))
                ->update([$holder => null, $rate => null]);

            foreach ($commissions as $businessId => $commission) {
                Business::whereKey($businessId)->update([
                    $holder => $manager->id,
                    $rate => $commission,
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
        [$holder] = $this->columns($manager);

        if ((int) $business->getAttribute($holder) !== $manager->id) {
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
        $columns = $manager->role->portfolioColumns();

        return $columns !== null
            && $manager->active_business_id !== null
            && Business::whereKey($manager->active_business_id)
                ->where($columns[0], $manager->id)
                ->exists();
    }

    /**
     * An order was delivered: its business's account manager and its
     * fulfilment manager each earn their own rate there, once. Never for
     * a test order, never without a manager or a rate, never when he is
     * paid a salary only. The rate of that day is written down, so a later
     * change touches future orders only, and a business moved to another
     * manager leaves the first what he earned.
     */
    public function payOnDelivered(Order $order): void
    {
        if ($order->is_test) {
            return;
        }

        $business = Business::find($order->business_id);

        if ($business === null) {
            return;
        }

        foreach ([UserRole::ACCOUNT_MANAGER, UserRole::FULFILMENT_MANAGER] as $role) {
            [$holder, $rate] = $role->portfolioColumns() ?? ['', ''];
            $managerId = $business->getAttribute($holder);
            $amount = (float) ($business->getAttribute($rate) ?? 0);

            if ($managerId === null || $amount <= 0) {
                continue;
            }

            $manager = User::withoutGlobalScope(BusinessScope::class)
                ->with('accountManagerProfile')
                ->where('role', $role)
                ->whereKey((int) $managerId)
                ->first();

            if ($manager === null || $manager->accountManagerProfile?->payment_mode->paysCommission() !== true) {
                continue;
            }

            DB::transaction(function () use ($order, $business, $manager, $amount) {
                // Already holding a commission on this order (delivered
                // twice by a courier's repeated report): nothing more.
                if ($this->heldOn($order->id, $manager->id) > 0) {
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

    /** Net commission one manager currently holds on one order. */
    private function heldOn(int $orderId, int $managerId): float
    {
        return (float) AccountManagerLedgerEntry::where('order_id', $orderId)
            ->where('account_manager_id', $managerId)
            ->sum('amount');
    }

    /**
     * "X already has an account manager." or "... a fulfilment manager."
     */
    public static function takenMessage(UserRole $role, string $business): string
    {
        return $role === UserRole::FULFILMENT_MANAGER
            ? __(':business already has a fulfilment manager.', ['business' => $business])
            : __(':business already has an account manager.', ['business' => $business]);
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function columns(User $user): array
    {
        return $user->role->portfolioColumns() ?? throw new InvalidArgumentException('Not a manager.');
    }

    private function assertManager(User $user): void
    {
        $this->columns($user);
    }
}
