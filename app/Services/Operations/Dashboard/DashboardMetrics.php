<?php

namespace App\Services\Operations\Dashboard;

use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Models\DailyStatsSummary;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The one place dashboard figures are calculated — admin, agent, super
 * admin and mobile all read from here, so the same business and period
 * always show the same numbers.
 *
 * Everything is counted live from the orders themselves, by each order's
 * CURRENT status: an order confirmed and later cancelled is a cancelled
 * order, and one confirmed twice is still one confirmed order. Orders
 * belong to the day they were created, so every figure of a period
 * describes the same set of orders. Test and deleted orders never count.
 *
 * Commissions are the exception: they come from the commission ledger,
 * by the day each entry was written — the same reading the commissions
 * pages use.
 *
 * Rows come back shaped like daily_stats_summary rows (unsaved models),
 * which is what the dashboards were built to read.
 */
class DashboardMetrics
{
    /** Refused at the door, on the way back, or back in the warehouse. */
    public const RETURNED = [
        OrderDeliveryStatus::REFUSED,
        OrderDeliveryStatus::RETURNED_IN_TRANSIT,
        OrderDeliveryStatus::RETURN_RECEIVED,
    ];

    /** What a row can be split by, besides its day. */
    private const DIMENSIONS = ['store_id', 'agent_id', 'product_id', 'delivery_account_id', 'source_platform'];

    /**
     * One row per day of the window that has orders (or commissions), or
     * one per day and per $dimension value when a dimension is given.
     *
     * Filters narrow the orders counted: `store_ids`, `source` (the
     * order's source_platform) and `agent_id` (the agent it is assigned
     * to). A dimension only keeps orders that have one — unassigned
     * orders are on no agent row, unshipped ones on no courier row.
     *
     * @param  array{store_ids?: list<int>, source?: string|null, agent_id?: int|null}  $filters
     * @return Collection<int, DailyStatsSummary>
     */
    public function daily(int $businessId, CarbonInterface $since, CarbonInterface $until, array $filters = [], ?string $dimension = null): Collection
    {
        if ($dimension !== null && ! in_array($dimension, self::DIMENSIONS, true)) {
            throw new InvalidArgumentException("Unknown dashboard dimension [{$dimension}].");
        }

        $rows = [];

        foreach ($this->orderFigures($businessId, $since, $until, $filters, $dimension) as $figures) {
            $rows[$figures->stat_date.'|'.$figures->dimension] = [
                ...$this->blankRow($businessId, $figures->stat_date, $dimension, $figures->dimension),
                'orders_count' => (int) $figures->orders_count,
                'assigned_count' => (int) $figures->assigned_count,
                'confirmed_count' => (int) $figures->confirmed_count,
                'submitted_to_courier_count' => (int) $figures->submitted_to_courier_count,
                'delivered_count' => (int) $figures->delivered_count,
                'returned_count' => (int) $figures->returned_count,
                'cancelled_count' => (int) $figures->cancelled_count,
                'refused_count' => (int) $figures->refused_count,
                'revenue_confirmed' => round((float) $figures->revenue_confirmed, 2),
                'revenue_delivered' => round((float) $figures->revenue_delivered, 2),
                'delivery_seconds_total' => (int) ($figures->delivery_seconds_total ?? 0),
            ];
        }

        // Commissions only mean something business-wide or per agent.
        if ($dimension === null || $dimension === 'agent_id') {
            foreach ($this->commissionFigures($businessId, $since, $until, $filters, $dimension) as $figures) {
                $key = $figures->stat_date.'|'.$figures->dimension;
                $rows[$key] ??= $this->blankRow($businessId, $figures->stat_date, $dimension, $figures->dimension);
                $rows[$key]['commission_total'] = round((float) $figures->total, 2);
            }
        }

        return collect($rows)
            ->map(fn (array $row) => (new DailyStatsSummary)->forceFill($this->withRates($row)))
            ->sortBy(fn (DailyStatsSummary $row) => $row->stat_date->toDateString())
            ->values();
    }

    /**
     * @param  array{store_ids?: list<int>, source?: string|null, agent_id?: int|null}  $filters
     * @return Collection<int, object>
     */
    private function orderFigures(int $businessId, CarbonInterface $since, CarbonInterface $until, array $filters, ?string $dimension): Collection
    {
        $in = fn (array $cases): string => implode(',', array_map(fn ($case) => "'{$case->value}'", $cases));
        $delivered = "orders.delivery_status = '".OrderDeliveryStatus::DELIVERED->value."'";
        $confirmed = 'orders.confirmation_status in ('.$in(OrderConfirmationStatus::confirmedByCustomer()).')';

        $query = $this->orders($businessId, $since, $until, $filters)
            ->selectRaw('date(orders.created_at) as stat_date')
            ->selectRaw('count(*) as orders_count')
            ->selectRaw('sum(case when orders.assigned_agent_id is not null then 1 else 0 end) as assigned_count')
            ->selectRaw("sum(case when {$confirmed} then 1 else 0 end) as confirmed_count")
            ->selectRaw("sum(case when orders.confirmation_status = '".OrderConfirmationStatus::SUBMITTED_TO_COURIER->value."' then 1 else 0 end) as submitted_to_courier_count")
            ->selectRaw("sum(case when {$delivered} then 1 else 0 end) as delivered_count")
            ->selectRaw('sum(case when orders.delivery_status in ('.$in(self::RETURNED).') then 1 else 0 end) as returned_count')
            ->selectRaw("sum(case when orders.confirmation_status = '".OrderConfirmationStatus::CANCELLED->value."' then 1 else 0 end) as cancelled_count")
            ->selectRaw("sum(case when orders.delivery_status = '".OrderDeliveryStatus::REFUSED->value."' then 1 else 0 end) as refused_count")
            ->selectRaw("sum(case when {$confirmed} then orders.total_amount else 0 end) as revenue_confirmed")
            ->selectRaw("sum(case when {$delivered} then orders.total_amount else 0 end) as revenue_delivered")
            ->groupBy('stat_date');

        if ($dimension === 'product_id') {
            // One line per (order, product): an order holding the same
            // product on two lines is still one order for that product.
            $lines = DB::table('order_items')
                ->whereNotNull('product_id')
                ->whereNull('deleted_at')
                ->select('order_id', 'product_id')
                ->distinct();

            $query->joinSub($lines, 'lines', 'lines.order_id', '=', 'orders.id')
                ->selectRaw('lines.product_id as dimension')
                ->groupBy('lines.product_id');
        } elseif ($dimension !== null) {
            $column = $dimension === 'agent_id' ? 'assigned_agent_id' : $dimension;

            $query->whereNotNull("orders.{$column}")
                ->selectRaw("orders.{$column} as dimension")
                ->groupBy("orders.{$column}");
        } else {
            $query->selectRaw('null as dimension');
        }

        if ($dimension === 'delivery_account_id') {
            // Shipped → delivered, from the moment the parcel was marked
            // delivered in the order's history.
            $deliveredAt = DB::table('order_status_events')
                ->where('business_id', $businessId)
                ->where('to_status', OrderDeliveryStatus::DELIVERED->value)
                ->selectRaw('order_id, max(created_at) as delivered_at')
                ->groupBy('order_id');

            $seconds = DB::connection()->getDriverName() === 'sqlite'
                ? "cast(strftime('%s', history.delivered_at) as integer) - cast(strftime('%s', orders.shipped_at) as integer)"
                : 'timestampdiff(second, orders.shipped_at, history.delivered_at)';

            $query->leftJoinSub($deliveredAt, 'history', 'history.order_id', '=', 'orders.id')
                ->selectRaw("sum(case when {$delivered} and orders.shipped_at is not null and history.delivered_at is not null then {$seconds} else 0 end) as delivery_seconds_total");
        }

        return $query->get();
    }

    /**
     * Commission ledger totals per day written: one agent's when the
     * agent filter is set, each agent's on the agent dimension, and every
     * confirmation agent's together otherwise. Reversals are negative
     * entries, so a taken-back commission nets out by itself.
     *
     * @param  array{store_ids?: list<int>, source?: string|null, agent_id?: int|null}  $filters
     * @return Collection<int, object>
     */
    private function commissionFigures(int $businessId, CarbonInterface $since, CarbonInterface $until, array $filters, ?string $dimension): Collection
    {
        $storeIds = $filters['store_ids'] ?? [];
        $source = $filters['source'] ?? null;
        $agentId = $filters['agent_id'] ?? null;

        $query = DB::table('commission_ledger_entries as entries')
            ->join('users', 'users.id', '=', 'entries.user_id')
            ->where('entries.business_id', $businessId)
            ->whereBetween('entries.created_at', [$since->copy()->startOfDay(), $until->copy()->endOfDay()])
            ->selectRaw('date(entries.created_at) as stat_date, sum(entries.amount) as total')
            ->groupBy('stat_date');

        if ($agentId !== null) {
            $query->where('entries.user_id', $agentId);
        } else {
            $query->where('users.role', UserRole::CONFIRMATION_AGENT->value);
        }

        if ($storeIds !== [] || $source !== null) {
            $query->join('orders', 'orders.id', '=', 'entries.order_id')
                ->when($storeIds !== [], fn (Builder $query) => $query->whereIn('orders.store_id', $storeIds))
                ->when($source !== null, fn (Builder $query) => $query->where('orders.source_platform', $source));
        }

        if ($dimension === 'agent_id') {
            $query->selectRaw('entries.user_id as dimension')->groupBy('entries.user_id');
        } else {
            $query->selectRaw('null as dimension');
        }

        return $query->get();
    }

    /**
     * Real orders of the business created in the window, narrowed by the
     * filters. A plain query on purpose: this runs from queued jobs and
     * console commands too, where the business scope has no user to read.
     *
     * @param  array{store_ids?: list<int>, source?: string|null, agent_id?: int|null}  $filters
     */
    private function orders(int $businessId, CarbonInterface $since, CarbonInterface $until, array $filters): Builder
    {
        $storeIds = $filters['store_ids'] ?? [];
        $source = $filters['source'] ?? null;
        $agentId = $filters['agent_id'] ?? null;

        return DB::table('orders')
            ->where('orders.business_id', $businessId)
            ->where('orders.is_test', false)
            ->whereNull('orders.deleted_at')
            ->whereBetween('orders.created_at', [$since->copy()->startOfDay(), $until->copy()->endOfDay()])
            ->when($storeIds !== [], fn (Builder $query) => $query->whereIn('orders.store_id', $storeIds))
            ->when($source !== null, fn (Builder $query) => $query->where('orders.source_platform', $source))
            ->when($agentId !== null, fn (Builder $query) => $query->where('orders.assigned_agent_id', $agentId));
    }

    /**
     * @return array<string, mixed>
     */
    private function blankRow(int $businessId, string $statDate, ?string $dimension, mixed $value): array
    {
        $row = [
            'business_id' => $businessId,
            'stat_date' => $statDate,
            'store_id' => null,
            'agent_id' => null,
            'product_id' => null,
            'delivery_account_id' => null,
            'source_platform' => null,
            'orders_count' => 0,
            'assigned_count' => 0,
            'confirmed_count' => 0,
            'submitted_to_courier_count' => 0,
            'delivered_count' => 0,
            'returned_count' => 0,
            'cancelled_count' => 0,
            'refused_count' => 0,
            'revenue_confirmed' => 0.0,
            'revenue_delivered' => 0.0,
            'commission_total' => 0.0,
            'confirm_seconds_total' => 0,
            'delivery_seconds_total' => 0,
        ];

        if ($dimension !== null) {
            $row[$dimension] = $dimension === 'source_platform' ? (string) $value : (int) $value;
        }

        return $row;
    }

    /**
     * Same rates the stored rows carried: confirmed over orders, and
     * delivered over what reached a courier. Null when the base is empty.
     *
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    private function withRates(array $row): array
    {
        $row['confirmation_rate'] = $row['orders_count'] > 0
            ? round(($row['confirmed_count'] / $row['orders_count']) * 100, 2)
            : null;

        $row['delivery_success_rate'] = $row['submitted_to_courier_count'] > 0
            ? round(($row['delivered_count'] / $row['submitted_to_courier_count']) * 100, 2)
            : null;

        
        return $row;
    }
}
