<?php

namespace App\Services\Operations\Finance;

use App\Enums\OrderDeliveryStatus;
use App\Models\CourierSettlement;
use App\Models\DeliveryAccount;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Services\Operations\Settlements\CourierSettlementService;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Cash tracking: one row per courier account with how the period's
 * parcels went and how much cash it is still holding. One business
 * (Finance › Cash tracking) or every business (the super admin's page).
 *
 * Two kinds of figure sit side by side on purpose:
 *  - period figures (shipped, delivered, returned, collected, delivery
 *    cost) follow the date filter: they describe work done in the window;
 *  - "still owed" and "last settlement" ignore it: a balance is a fact
 *    about now, not about a period, and filtering it by date would hide
 *    money that is genuinely outstanding.
 */
class CashTracking
{
    private const RETURNED = [
        OrderDeliveryStatus::REFUSED,
        OrderDeliveryStatus::RETURNED_IN_TRANSIT,
        OrderDeliveryStatus::RETURN_RECEIVED,
    ];

    /**
     * @param  int|null  $businessId  null: every business, each row naming its own.
     * @return list<array<string, mixed>>
     */
    public function rows(?int $businessId, Carbon $since, Carbon $until): array
    {
        $accounts = DeliveryAccount::withoutGlobalScope(BusinessScope::class)
            ->when($businessId !== null, fn ($query) => $query->where('business_id', $businessId))
            ->with(['courier:id,name,logo', 'business:id,name,logo'])
            ->orderBy('label')
            ->get();

        $period = $this->periodFigures($businessId, $since, $until);

        // Delivered parcels no closed settlement period covers yet, net of
        // what the courier charges to deliver them. Same rule as the
        // dashboard's "Expected" so the two never disagree.
        $owed = $this->shippedOrders($businessId)
            ->where('delivery_status', OrderDeliveryStatus::DELIVERED)
            ->whereNotExists(fn ($query) => $query->selectRaw('1')
                ->from('courier_settlements')
                ->whereColumn('courier_settlements.delivery_account_id', 'orders.delivery_account_id')
                ->where('courier_settlements.status', '!=', 'pending')
                ->whereNull('courier_settlements.deleted_at')
                ->whereColumn('courier_settlements.period_start', '<=', 'orders.shipped_at')
                ->whereColumn('courier_settlements.period_end', '>=', 'orders.shipped_at'))
            ->toBase()
            ->selectRaw('delivery_account_id as id, count(*) as parcels, coalesce(sum(total_amount - coalesce(delivery_cost, 0)), 0) as amount')
            ->groupBy('delivery_account_id')
            ->get()
            ->keyBy('id');

        $lastSettlements = CourierSettlement::withoutGlobalScope(BusinessScope::class)
            ->where('status', '!=', 'pending')
            ->whereIn('id', fn ($query) => $query->selectRaw('max(id)')
                ->from('courier_settlements')
                ->when($businessId !== null, fn ($q) => $q->where('business_id', $businessId))
                ->where('status', '!=', 'pending')
                ->whereNull('deleted_at')
                ->groupBy('delivery_account_id'))
            ->get()
            ->keyBy('delivery_account_id');

        return array_values($accounts->map(function (DeliveryAccount $account) use ($period, $owed, $lastSettlements) {
            $last = $lastSettlements->get($account->id);

            return [
                'id' => $account->id,
                'name' => $account->label,
                'subtitle' => $account->courier?->name,
                'image' => $account->courier?->logo,
                'business' => $account->business === null ? null : [
                    'id' => $account->business->id,
                    'name' => $account->business->name,
                    'logo' => $account->business->logo,
                ],
                ...$this->rowFigures($period->get($account->id)),
                'stillOwedMad' => round((float) ($owed->get($account->id)->amount ?? 0), 2),
                'unsettledParcels' => (int) ($owed->get($account->id)->parcels ?? 0),
                'lastSettlement' => $last === null ? null : $this->settlementSummary(
                    $last->period_end,
                    (float) ($last->difference_amount ?? 0),
                ),
            ];
        })->all());
    }

    /**
     * Non-test orders handed to a courier account.
     *
     * @return Builder<Order>
     */
    private function shippedOrders(?int $businessId): Builder
    {
        return Order::withoutGlobalScope(BusinessScope::class)
            ->when($businessId !== null, fn ($query) => $query->where('business_id', $businessId))
            ->where('is_test', false)
            ->whereNotNull('delivery_account_id');
    }

    /**
     * The period's parcels per account, grouped in one query: a parcel
     * belongs to the window of the day it was handed over (shipped_at),
     * and counts by where it stands now.
     *
     * @return Collection<int|string, \stdClass>
     */
    private function periodFigures(?int $businessId, Carbon $since, Carbon $until): Collection
    {
        $delivered = OrderDeliveryStatus::DELIVERED->value;
        $returned = implode(',', array_map(fn (OrderDeliveryStatus $status) => "'{$status->value}'", self::RETURNED));

        return $this->shippedOrders($businessId)
            ->whereBetween('shipped_at', [$since->copy()->startOfDay(), $until->copy()->endOfDay()])
            ->toBase()
            ->selectRaw('delivery_account_id as id, count(*) as shipped')
            ->selectRaw('sum(case when delivery_status = ? then 1 else 0 end) as delivered', [$delivered])
            ->selectRaw("sum(case when delivery_status in ({$returned}) then 1 else 0 end) as returned")
            ->selectRaw('sum(case when delivery_status = ? then total_amount else 0 end) as collected', [$delivered])
            // What the courier charged: the delivery price of delivered
            // parcels, plus what refused and returned ones cost.
            ->selectRaw('sum(case when delivery_status = ? then coalesce(delivery_cost, 0) else 0 end) + sum(coalesce(refused_cost, 0) + coalesce(returned_cost, 0)) as delivery_cost', [$delivered])
            ->groupBy('delivery_account_id')
            ->get()
            ->keyBy('id');
    }

    /**
     * @return array<string, int|float|null>
     */
    private function rowFigures(?object $figures): array
    {
        $shipped = (int) ($figures->shipped ?? 0);
        $delivered = (int) ($figures->delivered ?? 0);
        $returned = (int) ($figures->returned ?? 0);

        return [
            'shipped' => $shipped,
            'delivered' => $delivered,
            'returned' => $returned,
            'inTransit' => max(0, $shipped - $delivered - $returned),
            'deliveryRatePct' => $shipped > 0 ? round($delivered / $shipped * 100) : null,
            'returnRatePct' => $shipped > 0 ? round($returned / $shipped * 100) : null,
            'collectedMad' => round((float) ($figures->collected ?? 0), 2),
            'deliveryCostMad' => round((float) ($figures->delivery_cost ?? 0), 2),
        ];
    }

    /**
     * @return array{at: string, status: 'matched'|'short', differenceMad: float}
     */
    private function settlementSummary(CarbonInterface $at, float $difference): array
    {
        // Only a shortfall is worth flagging: an overpayment or a match
        // reads as "all good".
        $short = $difference <= -CourierSettlementService::MATCH_TOLERANCE_MAD;

        return [
            'at' => $at->toDateString(),
            'status' => $short ? 'short' : 'matched',
            'differenceMad' => round($difference, 2),
        ];
    }
}
