<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Enums\UserRole;

/**
 * The super admin's side of fulfilment managers: the account manager
 * screens (create, businesses with a commission each, salary, payouts),
 * for the role that runs the warehouse of its businesses.
 */
class FulfilmentManagerController extends AccountManagerController
{
    protected function role(): UserRole
    {
        return UserRole::FULFILMENT_MANAGER;
    }

    protected function kind(): string
    {
        return 'fulfilment';
    }

    protected function routePrefix(): string
    {
        return 'super-admin.fulfilment-managers';
    }

    protected function relationName(): string
    {
        return 'fulfilmentBusinesses';
    }
}
