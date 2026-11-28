<?php

namespace App\Console\Commands;

use App\Models\OrderItem;
use App\Models\Product;
use App\Services\Operations\Orders\OrderSyncService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class RelinkOrderItemsCommand extends Command
{
    /**
     * @var string
     */
    protected $signature = 'orders:relink-items
        {--business= : Only this business ID}
        {--fix : Save the links (without it, only a preview is shown)}';

    /**
     * @var string
     */
    protected $description = 'Link order lines that lost their product back to it, by the product name saved on the line';

    /**
     * An order line with no product is invisible to everything counted per
     * product (the dashboard breakdown, stock, product commission rules).
     * "Load orders" used to drop that link on Shopify orders; this puts it
     * back for the lines already affected.
     *
     * A line is matched to a product of its own store by name, the way the
     * order sync does it: the name saved on the line without its variant
     * ("Robe Longue (Gray)" → "Robe Longue"), ignoring case and spacing.
     * A name that fits no product, or more than one, is left alone and
     * listed.
     */
    public function handle(): int
    {
        $lines = DB::table('order_items as items')
            ->join('orders', 'orders.id', '=', 'items.order_id')
            ->whereNull('items.product_id')
            ->whereNull('items.deleted_at')
            ->whereNull('orders.deleted_at')
            ->whereNotNull('orders.store_id')
            ->when($this->option('business'), fn ($query, $id) => $query->where('orders.business_id', $id))
            ->orderBy('orders.id')
            ->get(['items.id', 'items.product_name_snapshot as name', 'orders.reference', 'orders.store_id']);

        if ($lines->isEmpty()) {
            $this->info('No order line is missing its product.');

            return self::SUCCESS;
        }

        /** @var array<int, array<string, list<int>>> $productsByStore store id => name key => product ids */
        $productsByStore = [];

        Product::withoutGlobalScopes()
            ->whereIn('store_id', $lines->pluck('store_id')->unique())
            ->get(['id', 'store_id', 'name'])
            ->each(function (Product $product) use (&$productsByStore) {
                $productsByStore[$product->store_id][OrderSyncService::nameKey((string) $product->name)][] = $product->id;
            });

        $fix = (bool) $this->option('fix');
        $linked = 0;
        $unmatched = 0;

        foreach ($lines as $line) {
            // "Title (Variant)" → "Title". A title that itself ends with a
            // bracket is tried whole first.
            $whole = OrderSyncService::nameKey((string) $line->name);
            $title = OrderSyncService::nameKey((string) preg_replace('/\s*\([^()]*\)\s*$/u', '', (string) $line->name));

            $matches = $productsByStore[$line->store_id][$whole]
                ?? $productsByStore[$line->store_id][$title]
                ?? [];

            if (count($matches) !== 1) {
                $unmatched++;
                $this->line(sprintf('%s  "%s"  →  %s', $line->reference, $line->name, $matches === [] ? 'no product with this name' : 'several products with this name'));

                continue;
            }

            $linked++;
            $this->line(sprintf('%s  "%s"  →  product #%d', $line->reference, $line->name, $matches[0]));

            if ($fix) {
                OrderItem::withoutGlobalScopes()->whereKey($line->id)->update(['product_id' => $matches[0]]);
            }
        }

        $this->info(sprintf(
            '%d lines %s; %d left without a product.',
            $linked,
            $fix ? 'linked' : 'would be linked',
            $unmatched,
        ));

        if (! $fix) {
            $this->comment('Nothing was changed. Run again with --fix to save the links.');
        }

        return self::SUCCESS;
    }
}
