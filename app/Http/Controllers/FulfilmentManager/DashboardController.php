<?php

namespace App\Http\Controllers\FulfilmentManager;

use App\Http\Controllers\SuperAdmin\DashboardController as PlatformDashboardController;
use App\Services\Operations\AccountManagers\AccountManagerService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The fulfilment manager's dashboard: the platform dashboard narrowed to
 * his businesses, showing its warehouse side only (parcels by business
 * and courier, the fulfilment team and its commissions), plus what the
 * platform owes him.
 */
class DashboardController extends PlatformDashboardController
{
    public function index(Request $request): Response
    {
        $user = $request->user();
        $businesses = $user->fulfilmentBusinesses()->orderBy('name')->get(['id', 'name']);

        return Inertia::render('super-admin/dashboard', [
            ...$this->payload($request, $businesses),
            // Tells the page to wear his shell and show the warehouse only.
            'scope' => 'fulfilment',
            'owed' => app(AccountManagerService::class)->owed($user),
        ]);
    }
}
