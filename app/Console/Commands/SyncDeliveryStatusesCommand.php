<?php

namespace App\Console\Commands;

use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderReturnReason;
use App\Interfaces\DeliveryCourierInterface;
use App\Interfaces\ProvidesTrackingHistory;
use App\Models\CourierTrackingEvent;
use App\Models\DeliveryAccount;
use App\Models\Order;
use App\Services\Operations\IntegrationManagerService;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use Throwable;

class SyncDeliveryStatusesCommand extends Command
{
    /** The log channel (storage/logs/delivery-sync-YYYY-MM-DD.log). */
    private const LOG_CHANNEL = 'delivery_sync';

    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'orders:sync-delivery-statuses
        {--business= : Only sync orders for this business ID}
        {--history : Also fetch the courier history of finished parcels (delivered, cancelled…), without changing their status}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Poll couriers for delivery status updates on shipped, non-terminal orders';

    public function __construct(
        private readonly IntegrationManagerService $manager,
        private readonly OrderService $orderService,
    ) {
        parent::__construct();
    }

    /**
     * Most couriers give no webhook for delivery status changes, so this
     * is the only thing keeping orders.delivery_status from going stale
     * once a parcel ships. is_delivery_active (maintained solely by
     * OrderService::updateDeliveryStatus()/createShipment()) is what makes
     * "still in flight" a cheap indexed lookup instead of a
     * delivery_status NOT IN (...) scan.
     *
     * Orders are processed one delivery account at a time, so each courier
     * client is built once per account rather than once per order.
     */
    public function handle(): int
    {
        $businessId = $this->option('business');

        Log::channel(self::LOG_CHANNEL)->info('Sync started.', array_filter([
            'business' => $businessId,
            'history' => $this->option('history'),
        ]));

        // Parcels still on their way, plus orders that carry a tracking
        // number but have no delivery status yet (a parcel created outside
        // EasyFlow): those take the courier's status on their first sync.
        $baseQuery = fn () => Order::query()
            ->when(
                ! $this->option('history'),
                fn ($query) => $query->where(fn ($query) => $query->where('is_delivery_active', true)->orWhereNull('delivery_status')),
            )
            ->whereNotNull('courier_tracking_number')
            ->whereNotNull('delivery_account_id')
            ->when($businessId, fn ($query) => $query->where('business_id', $businessId));

        $failures = 0;
        $total = 0;

        // One account at a time, its orders in chunks: the full in-flight
        // set across every business never sits in memory at once, and the
        // courier client is still built once per account. chunkById (not
        // chunk) because updateDeliveryStatus() flips is_delivery_active,
        // the very column the query filters on — offset paging would skip
        // rows as the filtered set shrinks under it.
        $accountIds = $baseQuery()->distinct()->pluck('delivery_account_id');

        foreach ($accountIds as $accountId) {
            $account = DeliveryAccount::withoutGlobalScopes()->with('courier')->find((int) $accountId);

            if (! $account) {
                continue;
            }

            $courier = $this->manager->courierForAccount($account);
            $updated = 0;
            $checked = 0;

            $baseQuery()
                ->where('delivery_account_id', $accountId)
                ->chunkById(500, function (EloquentCollection $orders) use ($courier, &$updated, &$checked, &$failures) {
                    /** @var EloquentCollection<int, Order> $orders */
                    foreach ($orders as $order) {
                        $checked++;

                        // A finished parcel (only reached with --history) gets its
                        // history filled in; its status is left exactly as it is.
                        $finished = ! $order->is_delivery_active && $order->delivery_status !== null;

                        if ($finished && ! $courier instanceof ProvidesTrackingHistory) {
                            continue;
                        }

                        try {
                            $newStatus = $courier instanceof ProvidesTrackingHistory
                                ? $this->syncHistory($order, $courier)
                                : $this->currentStatus($order, $courier);

                            if ($finished) {
                                continue;
                            }

                            if ($newStatus !== null && $newStatus !== $order->delivery_status) {
                                // Couriers only ever give us a raw status label, never
                                // a structured reason — RETURNED_IN_TRANSIT is the one
                                // transition updateDeliveryStatus() requires a reason
                                // code for, so OTHER stands in for "courier-reported,
                                // no further detail available" here.
                                $returnReasonCode = $newStatus === OrderDeliveryStatus::RETURNED_IN_TRANSIT
                                    ? OrderReturnReason::OTHER
                                    : null;

                                $this->orderService->updateDeliveryStatus($order, $newStatus, returnReasonCode: $returnReasonCode);
                                $updated++;
                            }
                        } catch (RequestException|ConnectionException|InvalidArgumentException $e) {
                            $failures++;
                            $this->warn("Order #{$order->id} [{$order->reference}]: {$e->getMessage()}");
                        } catch (Throwable $e) {
                            $failures++;
                            $this->error("Order #{$order->id} [{$order->reference}]: {$e->getMessage()}");
                        }
                    }
                });

            $total += $checked;

            $this->info("{$account->label} ({$account->courier->name}): {$checked} checked, {$updated} updated.");
        }

        Log::channel(self::LOG_CHANNEL)->info('Sync finished.', [
            'orders' => $total,
            'failures' => $failures,
        ]);

        return $failures > 0 ? self::FAILURE : self::SUCCESS;
    }

    /**
     * Everything the command prints also goes to its own log file, so a
     * scheduled run nobody watched can still be read afterwards.
     */
    public function line($string, $style = null, $verbosity = null): void
    {
        parent::line($string, $style, $verbosity);

        Log::channel(self::LOG_CHANNEL)->log(match ($style) {
            'error' => 'error',
            'warning' => 'warning',
            default => 'info',
        }, (string) $string);
    }

    /**
     * The courier's latest status for a courier that only reports that.
     */
    private function currentStatus(Order $order, DeliveryCourierInterface $courier): ?OrderDeliveryStatus
    {
        $rawStatus = $courier->getCurrentStatus($order->courier_tracking_number);

        return $rawStatus === null ? null : $courier->mapDeliveryStatus($rawStatus);
    }

    /**
     * Saves every step of the parcel's journey (new steps only; the unique
     * key skips the ones already stored) and returns the status the order
     * should take.
     *
     * The order takes the latest step that means a status: a note like
     * "Client pas intéressé" maps to none and is skipped, so it never
     * hides the real step before it. With no meaningful step at all, a
     * tracked order keeps its status and a new one is "awaiting pickup".
     */
    private function syncHistory(Order $order, DeliveryCourierInterface&ProvidesTrackingHistory $courier): ?OrderDeliveryStatus
    {
        $steps = $courier->getTrackingHistory($order->courier_tracking_number);

        if ($steps === []) {
            return null;
        }

        $mapped = array_map(function (array $step) use ($courier) {
            try {
                return $courier->mapDeliveryStatus($step['status']);
            } catch (InvalidArgumentException) {
                return null;
            }
        }, $steps);

        CourierTrackingEvent::withoutGlobalScopes()->insertOrIgnore(array_map(fn (array $step, ?OrderDeliveryStatus $status) => [
            'business_id' => $order->business_id,
            'order_id' => $order->id,
            'status' => $step['status'],
            'delivery_status' => $status?->value,
            'payment_state' => $step['payment_state'],
            'happened_at' => $step['happened_at'],
            'created_at' => now(),
        ], $steps, $mapped));

        // A label we don't know is kept in the history exactly as the
        // courier wrote it, and never fails the parcel.
        $last = $steps[array_key_last($steps)]['status'];

        try {
            $courier->mapDeliveryStatus($last);
        } catch (InvalidArgumentException) {
            $this->warn("Order #{$order->id} [{$order->reference}]: unknown courier status [{$last}] kept in the history.");
        }

        // The latest step that means a status decides. The very last step
        // is often only a note ("Client pas intéressé", "Programmé"…),
        // which says nothing about where the parcel is.
        foreach (array_reverse($mapped) as $status) {
            if ($status !== null) {
                return $status;
            }
        }

        // Nothing meaningful yet: an order already tracked keeps its
        // status; a new one starts as awaiting pickup.
        if ($order->delivery_status !== null) {
            return null;
        }

        return OrderDeliveryStatus::AWAITING_PICKUP;
    }
}
