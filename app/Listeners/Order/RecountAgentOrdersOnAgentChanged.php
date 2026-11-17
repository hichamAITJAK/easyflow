<?php

namespace App\Listeners\Order;

use App\Events\Order\OrderAgentChanged;
use App\Listeners\Order\Concerns\IncrementsDailyStats;
use Illuminate\Contracts\Queue\ShouldQueue;

/**
 * Keeps each agent's "orders assigned" figure (orders_count on their
 * daily_stats_summary row) right when an order changes hands: the new
 * agent gains it and the previous one loses it. Both are recounted, so a
 * retry or a race with RecordOrderCreatedStat can never double count.
 */
class RecountAgentOrdersOnAgentChanged implements ShouldQueue
{
    use IncrementsDailyStats;

    public function handle(OrderAgentChanged $event): void
    {
        $order = $event->order;

        foreach (array_unique(array_filter([$event->previousAgentId, $order->assigned_agent_id])) as $agentId) {
            $this->recountAgentOrders($order, $agentId);
        }
    }
}
