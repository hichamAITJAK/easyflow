<?php

namespace App\Events\Order;

use App\Models\Order;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Fired whenever an order's assigned_agent_id actually changes — set,
 * moved to another agent, or cleared. Unlike OrderAssigned (a "you have a
 * new order" notice), this one also covers unassigning, and carries the
 * previous agent so both agents' stats can be put right.
 */
class OrderAgentChanged
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public readonly Order $order,
        public readonly ?int $previousAgentId,
    ) {}
}
