<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Http\Controllers\Concerns\ManagesUserAvatar;
use App\Http\Controllers\Controller;
use App\Http\Requests\SuperAdmin\SaveAccountManagerRequest;
use App\Models\AccountManagerLedgerEntry;
use App\Models\AccountManagerProfile;
use App\Models\Business;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use App\Support\PhoneNumber;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The super admin's side of account managers: create them, give each his
 * businesses and his pay, and settle what the platform owes him.
 * FulfilmentManagerController is the same screens for fulfilment managers:
 * only the hooks at the bottom differ.
 */
class AccountManagerController extends Controller
{
    use ManagesUserAvatar;

    public function __construct(private readonly AccountManagerService $accountManagers) {}

    public function index(): Response
    {
        $owed = AccountManagerLedgerEntry::whereNull('paid_at')
            ->selectRaw('account_manager_id, sum(amount) as owed')
            ->groupBy('account_manager_id')
            ->pluck('owed', 'account_manager_id');

        $managers = User::where('role', $this->role())
            ->with(['accountManagerProfile', $this->businessesRelation()])
            ->orderBy('name')
            ->get()
            ->map(fn (User $manager) => [
                ...$this->summary($manager),
                'owed' => round((float) ($owed[$manager->id] ?? 0), 2),
            ]);

        return Inertia::render('super-admin/account-managers/index', [
            'managers' => $managers,
            'kind' => $this->kind(),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('super-admin/account-managers/form', [
            'manager' => null,
            'businesses' => $this->assignableBusinesses(null),
            'avatarOptions' => $this->avatarOptions(),
            'kind' => $this->kind(),
        ]);
    }

    public function store(SaveAccountManagerRequest $request): RedirectResponse
    {
        $data = $request->validated();

        DB::transaction(function () use ($request, $data) {
            $manager = new User([
                'name' => $data['name'],
                'email' => $data['email'],
                'phone' => PhoneNumber::format($data['phone'] ?? null),
                'role' => $this->role(),
                'status' => $data['status'] ?? UserStatus::ACTIVE->value,
            ]);
            $manager->password = Hash::make($data['password']);
            $this->applyAvatar($request, $manager, $data);
            $manager->save();

            $this->savePay($manager, $data);
            $this->accountManagers->assign($manager, $request->commissions());
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => $this->role() === UserRole::FULFILMENT_MANAGER
            ? __('Fulfilment manager created.')
            : __('Account manager created.')]);

        return to_route($this->routePrefix().'.index');
    }

    /**
     * One manager: his details and businesses to edit, and what the
     * platform owes him with the lines behind it.
     */
    public function edit(User $accountManager): Response
    {
        $this->assertManager($accountManager);
        $accountManager->load(['accountManagerProfile', $this->businessesRelation()]);

        return Inertia::render('super-admin/account-managers/form', [
            'manager' => [
                ...$this->summary($accountManager),
                'phone' => $accountManager->phone,
            ],
            'businesses' => $this->assignableBusinesses($accountManager),
            'avatarOptions' => $this->avatarOptions(),
            'kind' => $this->kind(),
            'ledger' => [
                'owed' => $this->accountManagers->owed($accountManager),
                'paid' => round((float) AccountManagerLedgerEntry::where('account_manager_id', $accountManager->id)->whereNotNull('paid_at')->sum('amount'), 2),
                'entries' => $this->entries($accountManager),
            ],
        ]);
    }

    public function update(SaveAccountManagerRequest $request, User $accountManager): RedirectResponse
    {
        $this->assertManager($accountManager);
        $data = $request->validated();

        DB::transaction(function () use ($request, $data, $accountManager) {
            $accountManager->fill([
                'name' => $data['name'],
                'email' => $data['email'],
                'phone' => PhoneNumber::format($data['phone'] ?? null),
                'status' => $data['status'] ?? $accountManager->status,
            ]);

            if (! empty($data['password'])) {
                $accountManager->password = Hash::make($data['password']);
            }

            $this->applyAvatar($request, $accountManager, $data);
            $accountManager->save();

            $this->savePay($accountManager, $data);
            $this->accountManagers->assign($accountManager, $request->commissions());
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => $this->role() === UserRole::FULFILMENT_MANAGER
            ? __('Fulfilment manager updated.')
            : __('Account manager updated.')]);

        return to_route($this->routePrefix().'.edit', $accountManager);
    }

    /**
     * Settle everything owed to him as of now.
     */
    public function payOut(User $accountManager): RedirectResponse
    {
        $this->assertManager($accountManager);

        $paid = $this->accountManagers->payOut($accountManager);

        Inertia::flash('toast', [
            'type' => 'success',
            'message' => __(':amount MAD marked as paid to :name.', ['amount' => number_format($paid, 2), 'name' => $accountManager->name]),
        ]);

        return back();
    }

    /**
     * Record a salary paid to him.
     */
    public function recordSalary(Request $request, User $accountManager): RedirectResponse
    {
        $this->assertManager($accountManager);

        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01', 'max:99999999'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);

        $this->accountManagers->recordSalary($accountManager, (float) $data['amount'], $data['note'] ?? null);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Salary recorded.')]);

        return back();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function savePay(User $manager, array $data): void
    {
        $paysSalary = in_array($data['payment_mode'], ['salary', 'salary_and_commission'], true);

        AccountManagerProfile::updateOrCreate(['user_id' => $manager->id], [
            'payment_mode' => $data['payment_mode'],
            'salary_amount' => $paysSalary ? $data['salary_amount'] : null,
            'salary_period' => $paysSalary ? $data['salary_period'] : null,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(User $manager): array
    {
        return [
            'id' => $manager->id,
            'name' => $manager->name,
            'email' => $manager->email,
            'status' => $manager->status->value,
            'avatar' => $manager->avatar,
            'last_login_at' => $manager->last_login_at?->toIso8601String(),
            'payment_mode' => $manager->accountManagerProfile?->payment_mode->value,
            'salary_amount' => $manager->accountManagerProfile?->salary_amount,
            'salary_period' => $manager->accountManagerProfile?->salary_period,
            'businesses' => $manager->getRelation($this->relationName())
                ->sortBy('name')
                ->map(fn (Business $business) => [
                    'business_id' => $business->id,
                    'name' => $business->name,
                    'commission' => $business->getAttribute($this->columns()[1]),
                ])
                ->values()
                ->all(),
        ];
    }

    /**
     * The businesses that can be given to this manager: the ones nobody
     * holds, and his own.
     *
     * @return array<int, array{id: int, name: string}>
     */
    private function assignableBusinesses(?User $manager): array
    {
        $holder = $this->columns()[0];

        return Business::query()
            ->where(fn ($query) => $query
                ->whereNull($holder)
                ->when($manager !== null, fn ($query) => $query->orWhere($holder, $manager->id)))
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn (Business $business) => ['id' => $business->id, 'name' => $business->name])
            ->all();
    }

    /**
     * His latest ledger lines, newest first.
     *
     * @return array<int, array<string, mixed>>
     */
    private function entries(User $manager): array
    {
        return AccountManagerLedgerEntry::where('account_manager_id', $manager->id)
            ->with('business:id,name')
            ->latest('id')
            ->limit(100)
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
            ])
            ->all();
    }

    private function assertManager(User $user): void
    {
        abort_unless($user->role === $this->role(), 404);
    }

    /** The role these screens manage. */
    protected function role(): UserRole
    {
        return UserRole::ACCOUNT_MANAGER;
    }

    /** Tells the shared pages which wording and links to use. */
    protected function kind(): string
    {
        return 'account';
    }

    protected function routePrefix(): string
    {
        return 'super-admin.account-managers';
    }

    protected function relationName(): string
    {
        return 'managedBusinesses';
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function columns(): array
    {
        return $this->role()->portfolioColumns() ?? ['account_manager_id', 'account_manager_commission'];
    }

    private function businessesRelation(): string
    {
        [$holder, $rate] = $this->columns();

        return $this->relationName().":id,name,{$holder},{$rate}";
    }
}
