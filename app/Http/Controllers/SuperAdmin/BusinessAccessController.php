<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Enums\AccessKind;
use App\Http\Controllers\Controller;
use App\Models\Business;
use App\Models\BusinessAccess;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The logins of a business (courier accounts, stores, bank accounts...).
 * The super admin writes them here; the account manager of the business
 * reads the same page from his own space (Manager\PortfolioController).
 */
class BusinessAccessController extends Controller
{
    public function index(Business $business): Response
    {
        return Inertia::render('super-admin/businesses/accesses', [
            ...self::page($business),
            'scope' => 'platform',
        ]);
    }

    public function store(Request $request, Business $business): RedirectResponse
    {
        $business->accesses()->create([
            ...$this->validated($request),
            'created_by' => $request->user()->id,
            'updated_by' => $request->user()->id,
        ]);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Access saved.')]);

        return back();
    }

    public function update(Request $request, Business $business, BusinessAccess $access): RedirectResponse
    {
        abort_unless($access->business_id === $business->id, 404);

        $access->update([
            ...$this->validated($request),
            'updated_by' => $request->user()->id,
        ]);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Access updated.')]);

        return back();
    }

    public function destroy(Business $business, BusinessAccess $access): RedirectResponse
    {
        abort_unless($access->business_id === $business->id, 404);

        $access->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Access deleted.')]);

        return back();
    }

    /**
     * The page's props, shared with the account manager's read-only view.
     *
     * @return array<string, mixed>
     */
    public static function page(Business $business): array
    {
        return [
            'business' => $business->only(['id', 'name', 'logo']),
            'kinds' => array_map(fn (AccessKind $kind) => $kind->value, AccessKind::cases()),
            'accesses' => $business->accesses()
                ->with('updater:id,name')
                ->orderBy('kind')
                ->orderBy('label')
                ->get()
                ->map(fn (BusinessAccess $access) => [
                    'id' => $access->id,
                    'kind' => $access->kind->value,
                    'label' => $access->label,
                    'url' => $access->url,
                    'login' => $access->login,
                    'secret' => $access->secret,
                    'notes' => $access->notes,
                    'updatedAt' => $access->updated_at?->toIso8601String(),
                    'updatedBy' => $access->updater?->name,
                ])
                ->values(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request): array
    {
        return $request->validate([
            'kind' => ['required', Rule::enum(AccessKind::class)],
            'label' => ['required', 'string', 'max:255'],
            'url' => ['nullable', 'string', 'max:500'],
            'login' => ['nullable', 'string', 'max:1000'],
            'secret' => ['nullable', 'string', 'max:1000'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);
    }
}
