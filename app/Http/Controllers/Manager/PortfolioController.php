<?php

namespace App\Http\Controllers\Manager;

use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Http\Controllers\Concerns\DescribesBusiness;
use App\Http\Controllers\Controller;
use App\Http\Controllers\SuperAdmin\BusinessAccessController;
use App\Models\AccountManagerLedgerEntry;
use App\Models\Business;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use Inertia\Inertia;
use Inertia\Response;
use InvalidArgumentException;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * An account manager's own space: the businesses he holds, the way into
 * each one, their users' passwords, and what the platform owes him.
 *
 * Every query here names the business ids itself and drops BusinessScope:
 * with a business open, the scope would quietly narrow everything to it.
 */
class PortfolioController extends Controller
{
    use DescribesBusiness;

    /** How far back the home page's delivered figures look. */
    private const WINDOW_DAYS = 30;

    public function __construct(private readonly AccountManagerService $accountManagers) {}

    /**
     * His businesses, each with the few numbers that say whether it needs
     * him today, and the one he has open.
     */
    public function index(Request $request): Response
    {
        $manager = $request->user();
        $businesses = $manager->managedBusinesses()->withCount('users')->orderBy('name')->get();
        $ids = $businesses->pluck('id')->all();

        $in = fn (array $cases): string => implode(',', array_map(fn ($case) => "'{$case->value}'", $cases));
        $since = now()->subDays(self::WINDOW_DAYS - 1)->startOfDay();

        $figures = Order::withoutGlobalScope(BusinessScope::class)
            ->whereIn('business_id', $ids)
            ->where('is_test', false)
            ->selectRaw('business_id')
            ->selectRaw('sum(case when confirmation_status in ('.$in(OrderConfirmationStatus::awaitingOutcome()).') then 1 else 0 end) as to_confirm')
            ->selectRaw("sum(case when confirmation_status = '".OrderConfirmationStatus::CONFIRMED->value."' and delivery_status is null then 1 else 0 end) as to_ship")
            ->selectRaw('sum(case when created_at >= ? and confirmation_status in ('.$in(OrderConfirmationStatus::confirmedByCustomer()).') then 1 else 0 end) as confirmed', [$since])
            ->selectRaw("sum(case when created_at >= ? and delivery_status = '".OrderDeliveryStatus::DELIVERED->value."' then 1 else 0 end) as delivered", [$since])
            ->groupBy('business_id')
            ->get()
            ->keyBy('business_id');

        $owed = AccountManagerLedgerEntry::where('account_manager_id', $manager->id)
            ->whereNull('paid_at')
            ->selectRaw('business_id, sum(amount) as owed')
            ->groupBy('business_id')
            ->pluck('owed', 'business_id');

        return Inertia::render('manager/home', [
            'windowDays' => self::WINDOW_DAYS,
            'businesses' => $businesses->map(function (Business $business) use ($figures, $owed, $manager) {
                $row = $figures->get($business->id);
                $confirmed = (int) ($row->confirmed ?? 0);
                $delivered = (int) ($row->delivered ?? 0);

                return [
                    'id' => $business->id,
                    'name' => $business->name,
                    'slug' => $business->slug,
                    'status' => $business->status->value,
                    'usersCount' => (int) $business->users_count,
                    'createdAt' => $business->created_at?->toIso8601String(),
                    'open' => $manager->active_business_id === $business->id,
                    'commission' => $business->account_manager_commission === null ? null : (float) $business->account_manager_commission,
                    'toConfirm' => (int) ($row->to_confirm ?? 0),
                    'toShip' => (int) ($row->to_ship ?? 0),
                    'delivered' => $delivered,
                    'deliveryRate' => $confirmed > 0 ? (int) round($delivered / $confirmed * 100) : null,
                    'owed' => round((float) ($owed[$business->id] ?? 0), 2),
                ];
            })->values(),
            'owed' => $this->accountManagers->owed($manager),
        ]);
    }

    /**
     * Open a business: he works in it as its admin until he opens another.
     */
    public function open(Request $request, Business $business): RedirectResponse
    {
        try {
            $this->accountManagers->open($request->user(), $business);
        } catch (InvalidArgumentException) {
            abort(404);
        }

        // A fulfilment manager adding an agent to this business goes
        // straight to the form.
        if ($request->user()->role === UserRole::FULFILMENT_MANAGER && $request->input('then') === 'new-agent') {
            return to_route('users.create', ['role' => UserRole::FULFILMENT_AGENT->value]);
        }

        return to_route('dashboard');
    }

    /**
     * The details of one of his businesses, on the very page the super
     * admin reads them on: its counts, its team (with a new password one
     * click away, the admin's included), its stores and its couriers.
     * Read-only beyond the passwords: no edit, no suspend, no cancel.
     */
    public function show(Request $request, Business $business): Response
    {
        $this->assertHolds($request->user(), $business);

        return Inertia::render('super-admin/businesses/show', [
            ...$this->businessDetails($business),
            // Tells the page to wear his shell and drop the platform's actions.
            'scope' => 'manager',
        ]);
    }

    /**
     * The logins of one of his businesses (couriers, stores, banks...),
     * written by the super admin. Read-only for him.
     */
    public function accesses(Request $request, Business $business): Response
    {
        $this->assertHolds($request->user(), $business);

        return Inertia::render('super-admin/businesses/accesses', [
            ...BusinessAccessController::page($business),
            // Tells the page to wear his shell and drop the write actions.
            'scope' => 'manager',
        ]);
    }

    /**
     * Set a new password for a user of one of his businesses. Their phone
     * sessions end too: a reset usually means the old password is no
     * longer trusted.
     */
    public function resetUserPassword(Request $request, Business $business, User $user): RedirectResponse
    {
        $this->assertHolds($request->user(), $business);
        // The stored column, not the accessor: only real members of the business.
        abort_unless((int) $user->getRawOriginal('business_id') === $business->id, 404);

        $data = $request->validate([
            'password' => ['required', 'string', Password::default(), 'confirmed'],
        ]);

        DB::transaction(function () use ($user, $data) {
            $user->forceFill(['password' => Hash::make($data['password'])])->save();
            PersonalAccessToken::where('tokenable_type', User::class)
                ->where('tokenable_id', $user->id)
                ->delete();
        });

        Inertia::flash('toast', [
            'type' => 'success',
            'message' => __('Password reset for :name.', ['name' => $user->name]),
        ]);

        return back();
    }

    /**
     * What the platform owes him and has paid him: totals, the split by
     * business, and the lines behind them.
     */
    public function commissions(Request $request): Response
    {
        $manager = $request->user()->load('accountManagerProfile');
        $entries = AccountManagerLedgerEntry::where('account_manager_id', $manager->id);

        $byBusiness = (clone $entries)
            ->whereNotNull('business_id')
            ->selectRaw('business_id')
            ->selectRaw('sum(amount) as earned')
            ->selectRaw('sum(case when paid_at is null then amount else 0 end) as owed')
            ->selectRaw("sum(case when entry_type = 'commission' then 1 when entry_type = 'reversal' then -1 else 0 end) as orders")
            ->groupBy('business_id')
            ->get()
            ->keyBy('business_id');

        $names = Business::whereIn('id', $byBusiness->keys())->pluck('name', 'id');
        $rates = $manager->portfolio()->pluck($manager->role->portfolioColumns()[1] ?? 'account_manager_commission', 'id');

        return Inertia::render('manager/commissions', [
            'pay' => [
                'mode' => $manager->accountManagerProfile?->payment_mode->value,
                'salaryAmount' => $manager->accountManagerProfile?->salary_amount,
                'salaryPeriod' => $manager->accountManagerProfile?->salary_period,
            ],
            'totals' => [
                'owed' => $this->accountManagers->owed($manager),
                'paid' => round((float) (clone $entries)->whereNotNull('paid_at')->sum('amount'), 2),
            ],
            'businesses' => $byBusiness->map(fn (object $row) => [
                'id' => (int) $row->business_id,
                'name' => $names[$row->business_id] ?? '—',
                'rate' => isset($rates[$row->business_id]) ? (float) $rates[$row->business_id] : null,
                'orders' => (int) $row->orders,
                'earned' => round((float) $row->earned, 2),
                'owed' => round((float) $row->owed, 2),
            ])->sortBy('name')->values(),
            'entries' => (clone $entries)
                ->with('business:id,name')
                ->latest('id')
                ->limit(200)
                ->get()
                ->map(fn (AccountManagerLedgerEntry $entry) => [
                    'id' => $entry->id,
                    'type' => $entry->entry_type,
                    'amount' => (float) $entry->amount,
                    'business' => $entry->business?->name,
                    'order_id' => $entry->order_id,
                    'note' => $entry->note,
                    'paid_at' => $entry->paid_at?->toIso8601String(),
                    'created_at' => $entry->created_at?->toIso8601String(),
                ]),
        ]);
    }

    private function assertHolds(User $manager, Business $business): void
    {
        abort_unless($business->account_manager_id === $manager->id, 404);
    }
}
