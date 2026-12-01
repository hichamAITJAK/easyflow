<?php

namespace App\Http\Controllers\Manager;

use App\Http\Controllers\SuperAdmin\DashboardController as PlatformDashboardController;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The super admin's dashboard, narrowed to the businesses one account
 * manager holds: same figures, same filters, same screen.
 */
class DashboardController extends PlatformDashboardController
{
    public function index(Request $request): Response
    {
        $businesses = $request->user()->managedBusinesses()->orderBy('name')->get(['id', 'name']);

        return Inertia::render('super-admin/dashboard', [
            ...$this->payload($request, $businesses),
            // Tells the page to wear the manager's shell and links.
            'scope' => 'manager',
        ]);
    }
}
