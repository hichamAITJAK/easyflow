<?php

namespace App\Services\Operations\Dashboard;

use App\Enums\OrderDeliveryStatus;
use App\Models\CourierSettlement;
use App\Models\DeliveryAccount;
use App\Models\Order;
use App\Models\OrderStatusEvent;
use App\Models\Scopes\BusinessScope;
use App\Services\Operations\Settlements\CourierSettlementService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * The Finance card of the platform dashboard (super admin, account
 * manager): the same three figures as a business admin's dashboard
 * (income, cash still with the couriers, parcel pipeline), summed over
 * several businesses and narrowable to one courier account. Read live
 * from orders, status events and settlements; test orders never count.
 */
class PlatformFinance
{
    /**
     * Every courier account of the businesses, named "Courier — Business"
     * so two businesses on the same courier stay apart. A business with
     * two accounts of one courier also gets the account's label.
     *
     * @param  array<int, int>  $businessIds
     * @param  Collection<int|string, string>  $names  business id => name
     * @return list<array{value: string, label: string, kind: string}>
     */
    public function carrierOptions(array $businessIds, Collection $names): array
    {
        $accounts = DeliveryAccount::withoutGlobalScope(BusinessScope::class)
            ->whereIn('business_id', $businessIds)
            ->with('courier:id,name')
            ->get(['id', 'business_id', 'courier_id', 'label']);

        $labelled = $accounts->map(fn (DeliveryAccount $account) => [
            'id' => $account->id,
            'label' => ($account->courier->name ?? $account->label).' — '.($names[$account->business_id] ?? '—'),
            'account' => $account->label,
        ]);
        $repeated = $labelled->countBy('label')->filter(fn (int $count) => $count > 1);

        return array_values($labelled
            ->map(fn (array $row) => [
                'value' => 'acc:'.$row['id'],
                'label' => $repeated->has($row['label']) ? "{$row['label']} · {$row['account']}" : $row['label'],
                'kind' => 'account',
            ])
            ->sortBy('label', SORT_NATURAL | SORT_FLAG_CASE)
            ->values()
            ->all());
    }

    /**
     * @param  array<int, int>  $businessIds
     * @return array{income: array<string, mixed>, expected: array<string, mixed>, parcels: array<string, mixed>}
     */
    public function summary(array $businessIds, ?int $accountId, Carbon $since, Carbon $until): array
    {
        return [
            'income' => $this->income($businessIds, $accountId, $since, $until),
            'expected' => $this->expected($businessIds, $accountId),
            'parcels' => $this->parcels($businessIds, $accountId, $since, $until),
        ];
    }

    /**
     * Delivered money over the window, by day, week or month after its
     * length. A parcel counts on the day it was marked delivered.
     *
     * @param  array<int, int>  $businessIds
     * @return array<string, mixed>
     */
    private function income(array $businessIds, ?int $accountId, Carbon $since, Carbon $until): array
    {
        $byDate = OrderStatusEvent::withoutGlobalScope(BusinessScope::class)
            ->join('orders', 'orders.id', '=', 'order_status_events.order_id')
            ->whereIn('order_status_events.business_id', $businessIds)
            ->where('order_status_events.to_status', OrderDeliveryStatus::DELIVERED->value)
            ->whereBetween('order_status_events.created_at', [$since->copy()->startOfDay(), $until->copy()->endOfDay()])
            ->where('orders.is_test', false)
            ->where('orders.delivery_status', OrderDeliveryStatus::DELIVERED)
            ->when($accountId !== null, fn ($query) => $query->where('orders.delivery_account_id', $accountId))
            ->toBase()
            ->selectRaw('date(order_status_events.created_at) as day, sum(orders.total_amount) as amount, count(distinct orders.id) as count')
            ->groupBy('day')
            ->get()
            ->keyBy('day')
            ->map(fn (object $row) => ['amount' => (float) $row->amount, 'count' => (int) $row->count]);

        $days = (int) $since->diffInDays($until) + 1;
        $grain = match (true) {
            $days <= 31 => 'day',
            $days <= 120 => 'week',
            default => 'month',
        };

        $buckets = [];
        $cursor = $since->copy()->startOfDay();
        $last = $until->copy()->startOfDay();

        while ($cursor->lessThanOrEqualTo($last)) {
            $end = match ($grain) {
                'day' => $cursor->copy(),
                'week' => $cursor->copy()->addDays(6),
                default => $cursor->copy()->endOfMonth()->startOfDay(),
            };

            if ($end->greaterThan($last)) {
                $end = $last->copy();
            }

            $amount = 0.0;
            $settled = 0;

            for ($day = $cursor->copy(); $day->lessThanOrEqualTo($end); $day->addDay()) {
                $amount += (float) ($byDate->get($day->toDateString())['amount'] ?? 0);
                $settled += (int) ($byDate->get($day->toDateString())['count'] ?? 0);
            }

            $buckets[] = [
                'label' => $grain === 'month' ? $cursor->format('M') : $cursor->format('M j'),
                'amountMad' => round($amount, 2),
                'ordersSettled' => $settled,
            ];

            $cursor = $end->copy()->addDay();
        }

        return [
            'grain' => $grain,
            'totalMad' => round((float) $byDate->sum('amount'), 2),
            'buckets' => $buckets,
        ];
    }

    /**
     * Cash not yet in hand, net of delivery cost: every delivered parcel
     * no closed settlement covers yet. Also how the latest settlement
     * squared (a shortfall is flagged, anything else reads as matched).
     *
     * @param  array<int, int>  $businessIds
     * @return array<string, mixed>
     */
    private function expected(array $businessIds, ?int $accountId): array
    {
        $uncovered = Order::withoutGlobalScope(BusinessScope::class)
            ->whereIn('business_id', $businessIds)
            ->where('is_test', false)
            ->where('delivery_status', OrderDeliveryStatus::DELIVERED)
            ->whereNotNull('delivery_account_id')
            ->when($accountId !== null, fn ($query) => $query->where('delivery_account_id', $accountId))
            ->whereNotExists(fn ($query) => $query->selectRaw('1')
                ->from('courier_settlements')
                ->whereColumn('courier_settlements.delivery_account_id', 'orders.delivery_account_id')
                ->where('courier_settlements.status', '!=', 'pending')
                ->whereNull('courier_settlements.deleted_at')
                ->whereColumn('courier_settlements.period_start', '<=', 'orders.shipped_at')
                ->whereColumn('courier_settlements.period_end', '>=', 'orders.shipped_at'))
            ->toBase()
            ->selectRaw('count(*) as parcels, coalesce(sum(total_amount - coalesce(delivery_cost, 0)), 0) as amount')
            ->first();

        $closed = CourierSettlement::withoutGlobalScope(BusinessScope::class)
            ->whereIn('business_id', $businessIds)
            ->where('status', '!=', 'pending')
            ->when($accountId !== null, fn ($query) => $query->where('delivery_account_id', $accountId));

        $latest = (clone $closed)->latest('period_end')->first();
        $short = (clone $closed)
            ->where('difference_amount', '<=', -CourierSettlementService::MATCH_TOLERANCE_MAD)
            ->latest('period_end')
            ->first();

        return [
            'toReceiveMad' => round((float) ($uncovered->amount ?? 0), 2),
            'deliveredUnpaid' => (int) ($uncovered->parcels ?? 0),
            'lastSettlement' => match (true) {
                $short !== null => ['status' => 'difference', 'differenceMad' => round((float) $short->difference_amount, 2)],
                $latest !== null => ['status' => 'matched', 'differenceMad' => 0.0],
                default => null,
            },
        ];
    }

    /**
     * The window's parcels by current stage, each with its share.
     *
     * @param  array<int, int>  $businessIds
     * @return array<string, mixed>
     */
    private function parcels(array $businessIds, ?int $accountId, Carbon $since, Carbon $until): array
    {
        $byStatus = Order::withoutGlobalScope(BusinessScope::class)
            ->whereIn('business_id', $businessIds)
            ->where('is_test', false)
            ->whereNotNull('delivery_status')
            ->whereBetween('created_at', [$since->copy()->startOfDay(), $until->copy()->endOfDay()])
            ->when($accountId !== null, fn ($query) => $query->where('delivery_account_id', $accountId))
            ->toBase()
            ->selectRaw('delivery_status, count(*) as aggregate')
            ->groupBy('delivery_status')
            ->pluck('aggregate', 'delivery_status');

        $sum = fn (array $statuses): int => (int) collect($statuses)
            ->sum(fn (OrderDeliveryStatus $status) => (int) ($byStatus[$status->value] ?? 0));

        $stages = [
            'ready_to_ship' => [__('Ready to ship'), $sum([
                OrderDeliveryStatus::AWAITING_PICKUP,
                OrderDeliveryStatus::READY_FOR_PICKUP,
            ])],
            'shipped' => [__('Shipped'), $sum([
                OrderDeliveryStatus::IN_TRANSIT,
                OrderDeliveryStatus::OUT_FOR_DELIVERY,
                OrderDeliveryStatus::POSTPONED,
                OrderDeliveryStatus::CHANGED,
                OrderDeliveryStatus::DELIVERY_ATTEMPT_FAILED,
            ])],
            'delivered' => [__('Delivered'), $sum([OrderDeliveryStatus::DELIVERED])],
            'returned' => [__('Returned'), $sum([
                OrderDeliveryStatus::REFUSED,
                OrderDeliveryStatus::RETURNED_IN_TRANSIT,
                OrderDeliveryStatus::RETURN_RECEIVED,
            ])],
        ];
        $total = array_sum(array_column($stages, 1));

        return [
            'total' => $total,
            'stages' => collect($stages)->map(fn (array $stage, string $key) => [
                'key' => $key,
                'label' => $stage[0],
                'count' => $stage[1],
                'ratePct' => $total > 0 ? round($stage[1] / $total * 100, 1) : 0.0,
            ])->values()->all(),
        ];
    }
}
