<?php

namespace App\Listeners\Order\Concerns;

use App\Enums\CommissionAmountType;
use App\Events\Commission\CommissionEarned;
use App\Models\CommissionLedgerEntry;
use App\Models\CommissionRule;
use App\Models\Order;
use App\Models\OrderItem;
use Illuminate\Support\Collection;

/**
 * A confirmation agent's commission on one order, for the rules that pay
 * at a given moment (confirmed or delivered).
 *
 * Each line resolves to one rule: a product override, then a store
 * override, then the agent's default. The order then pays each rule ONCE:
 *
 *  - a fixed amount is "per order", so two lines on the same rule pay it
 *    one time, not twice;
 *  - a percentage is taken on the total of the lines that resolved to it.
 *
 * An order whose lines resolve to different rules (a product with its own
 * rule next to ordinary ones) pays each of those rules once.
 */
trait PaysOrderCommission
{
    /**
     * Records one ledger entry per rule that pays at $trigger and returns
     * the order's total (0 when none of its rules pays now).
     *
     * @param  Collection<int, OrderItem>  $items
     * @param  Collection<int, CommissionRule>  $rules  The agent's active rules.
     */
    private function payOrderCommission(
        Order $order,
        Collection $items,
        Collection $rules,
        CommissionRule $defaultRule,
        string $trigger,
    ): float {
        $storeRule = $order->store_id !== null
            ? $rules->first(fn (CommissionRule $rule) => $rule->store_id === $order->store_id)
            : null;

        /** @var array<int, array{rule: CommissionRule, lines: float}> $paying */
        $paying = [];

        foreach ($items as $item) {
            $productRule = $item->product_id !== null
                ? $rules->first(fn (CommissionRule $rule) => $rule->product_id === $item->product_id)
                : null;

            $rule = $productRule ?? $storeRule ?? $defaultRule;

            if ($rule->trigger_status !== $trigger) {
                continue;
            }

            $paying[$rule->id] ??= ['rule' => $rule, 'lines' => 0.0];
            $paying[$rule->id]['lines'] += (float) $item->unit_price * $item->quantity;
        }

        $total = 0.0;

        foreach ($paying as ['rule' => $rule, 'lines' => $lines]) {
            $amount = $rule->amount_type === CommissionAmountType::PERCENTAGE
                ? round($lines * ((float) $rule->amount / 100), 2)
                : round((float) $rule->amount, 2);

            $entry = CommissionLedgerEntry::create([
                'business_id' => $order->business_id,
                'user_id' => $order->assigned_agent_id,
                'order_id' => $order->id,
                'commission_rule_id' => $rule->id,
                'amount' => $amount,
                'entry_type' => 'earned',
            ]);

            CommissionEarned::dispatch($entry);

            $total += $amount;
        }

        return $total;
    }
}
