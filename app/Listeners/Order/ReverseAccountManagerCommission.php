<?php

namespace App\Listeners\Order;

use App\Events\Order\DeliveryStatusChanged;
use App\Services\Operations\AccountManagers\AccountManagerService;
use App\Services\Operations\Dashboard\DashboardMetrics;

/**
 * An order that was delivered and then comes back (refused, on its way
 * back, or back in the warehouse) takes the account manager's commission
 * back with it.
 */
class ReverseAccountManagerCommission
{
    public function __construct(private readonly AccountManagerService $accountManagers) {}

    public function handle(DeliveryStatusChanged $event): void
    {
        if (in_array($event->toStatus, DashboardMetrics::RETURNED, true)) {
            $this->accountManagers->reverseOnReturn($event->order);
        }
    }
}
