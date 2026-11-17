<?php

namespace App\Listeners\Order;

use App\Events\Order\OrderCreated;
use App\Listeners\Order\Concerns\IncrementsDailyStats;
use Illuminate\Contracts\Queue\ShouldQueue;

/**
 * Increments the pre-computed daily_stats_summary row(s) for a newly
 * created order (PRD section 5: dashboards never aggregate the live
 * orders table). Queued — the confirmation screen and order lists don't
 * read this listener's output synchronously, only the dashboard does.
 *
 * Excludes is_test orders unconditionally (UC-25): stats must never
 * include a test order under any circumstance.
 */
class RecordOrderCreatedStat implements ShouldQueue
{
    use IncrementsDailyStats;

    public function handle(OrderCreated $event): void
    {
        $order = $event->order;

        // The agent's count is recounted, not bumped: the order may get its
        // agent before or after this queued job runs (see OrderService::assign).
        $this->incrementDailyStat($order, 'orders_count', withAgent: false);

        if ($order->assigned_agent_id !== null) {
            $this->recountAgentOrders($order, $order->assigned_agent_id);
        }
    }
}
