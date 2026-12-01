<?php

namespace App\Listeners\Order;

use App\Events\Order\OrderDelivered;
use App\Services\Operations\AccountManagers\AccountManagerService;

/**
 * A delivered order earns its business's account manager that business's
 * amount per delivered order. Paid by the platform: it goes to his own
 * ledger and never to the business's commissions.
 */
class PayAccountManagerCommission
{
    public function __construct(private readonly AccountManagerService $accountManagers) {}

    public function handle(OrderDelivered $event): void
    {
        $this->accountManagers->payOnDelivered($event->order);
    }
}
