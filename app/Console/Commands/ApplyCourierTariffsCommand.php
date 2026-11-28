<?php

namespace App\Console\Commands;

use App\Enums\OrderDeliveryStatus;
use App\Models\Order;
use App\Services\Operations\Couriers\CourierTariffService;
use Illuminate\Console\Command;

class ApplyCourierTariffsCommand extends Command
{
    /**
     * @var string
     */
    protected $signature = 'couriers:apply-tariffs
        {--business= : Only this business ID}
        {--account= : Only this delivery account ID}
        {--all : Also recalculate parcels that already have a cost}
        {--dry-run : Show what would change without saving}';

    /**
     * @var string
     */
    protected $description = 'Fill the cost of courier parcels already delivered, refused or returned, from the price lists and each account\'s own prices';

    /**
     * Costs are normally written when a parcel's status changes. This is
     * for the parcels that finished before prices were set: by default
     * only the ones with no cost at all are filled, so nothing typed or
     * quoted earlier is overwritten unless --all asks for it.
     */
    public function handle(CourierTariffService $tariffs): int
    {
        $finished = [
            OrderDeliveryStatus::DELIVERED,
            OrderDeliveryStatus::REFUSED,
            OrderDeliveryStatus::RETURNED_IN_TRANSIT,
            OrderDeliveryStatus::RETURN_RECEIVED,
        ];

        $query = Order::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->whereNotNull('delivery_account_id')
            ->whereIn('delivery_status', $finished)
            ->when($this->option('business'), fn ($query, $id) => $query->where('business_id', $id))
            ->when($this->option('account'), fn ($query, $id) => $query->where('delivery_account_id', $id))
            ->when(! $this->option('all'), fn ($query) => $query
                ->whereNull('delivery_cost')
                ->whereNull('refused_cost')
                ->whereNull('returned_cost'))
            ->with(['deliveryAccount' => fn ($query) => $query->withoutGlobalScopes()->with('collectCity')]);

        $changed = 0;
        $skipped = 0;

        $query->chunkById(200, function ($orders) use ($tariffs, &$changed, &$skipped) {
            foreach ($orders as $order) {
                $costs = $tariffs->costsFor($order, $order->delivery_status);

                if ($costs === null) {
                    $skipped++;

                    continue;
                }

                $before = [
                    'delivery_cost' => $order->delivery_cost === null ? null : (float) $order->delivery_cost,
                    'refused_cost' => $order->refused_cost === null ? null : (float) $order->refused_cost,
                    'returned_cost' => $order->returned_cost === null ? null : (float) $order->returned_cost,
                ];

                if ($before === $costs) {
                    continue;
                }

                $changed++;

                $this->line(sprintf(
                    '%s  %s  %s  delivery %s → %s, refused %s → %s',
                    $order->reference,
                    $order->delivery_status->value,
                    $order->customer_city ?? '—',
                    $before['delivery_cost'] ?? '—',
                    $costs['delivery_cost'] ?? '—',
                    $before['refused_cost'] ?? '—',
                    $costs['refused_cost'] ?? '—',
                ));

                if (! $this->option('dry-run')) {
                    // Straight to the table: this is a correction of stored
                    // figures, not a new event on the order.
                    Order::withoutGlobalScopes()->whereKey($order->id)->update($costs);
                }
            }
        });

        $verb = $this->option('dry-run') ? 'would change' : 'changed';

        $this->info("{$changed} parcels {$verb}; {$skipped} skipped (their account has no prices).");

        return self::SUCCESS;
    }
}
