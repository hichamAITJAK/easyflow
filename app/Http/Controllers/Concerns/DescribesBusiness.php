<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Business;
use App\Models\Scopes\BusinessScope;

/**
 * The data behind a business's details page: its counts, its team, its
 * stores and its couriers. Read by the super admin for any business and
 * by an account manager for the ones he holds, so both see the same page.
 *
 * BusinessScope is dropped on every relation: an account manager may have
 * another business open, and the scope would then count that one instead.
 */
trait DescribesBusiness
{
    /**
     * @return array<string, mixed>
     */
    private function businessDetails(Business $business): array
    {
        $unscoped = fn ($query) => $query->withoutGlobalScope(BusinessScope::class);

        $business->loadCount([
            'users',
            'stores' => $unscoped,
            'orders' => $unscoped,
            'products' => $unscoped,
        ]);

        return [
            'business' => $business,
            'users' => $business->users()
                ->orderBy('name')
                ->get(['id', 'name', 'email', 'role', 'status', 'last_login_at']),
            'stores' => $business->stores()
                ->withoutGlobalScope(BusinessScope::class)
                ->with('platform:id,name,slug')
                ->orderBy('name')
                ->get(['id', 'platform_id', 'name', 'domain', 'connection_status', 'last_synced_at']),
            // Credentials stay hidden by the model; the page only needs to
            // know which couriers are wired up and whether they work.
            'deliveryAccounts' => $business->deliveryAccounts()
                ->withoutGlobalScope(BusinessScope::class)
                ->with(['courier:id,name,slug,logo', 'collectCity:id,name'])
                ->orderByDesc('is_default')
                ->orderBy('label')
                ->get(['id', 'courier_id', 'collect_city_id', 'label', 'is_default', 'status', 'created_at']),
        ];
    }
}
