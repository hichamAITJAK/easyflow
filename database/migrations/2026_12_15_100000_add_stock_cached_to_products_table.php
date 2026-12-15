<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * products.stock_cached: the same "units on hand" figure Product::STOCK_SQL
 * computes (variants' total when the product has variants, else its own
 * count, null when stock isn't tracked), stored so the low-stock filter and
 * the dashboard alert hit an index instead of evaluating a correlated
 * subquery for every products row on every load.
 *
 * Kept up to date by Product/ProductVariant model events and explicit
 * Product::refreshStockCache() calls after bulk variant deletes — see
 * Product::booted().
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->integer('stock_cached')->nullable()->after('inventory_quantity');
            $table->index(['business_id', 'is_active', 'stock_cached'], 'products_low_stock_index');
        });

        // Backfill with the exact expression the lowStock scope used to
        // evaluate per row (minus soft-deleted variants, which the products
        // page's visible sum has never counted).
        DB::table('products')->update([
            'stock_cached' => DB::raw(
                'coalesce((select sum(pv.inventory_quantity) from product_variants pv'
                .' where pv.product_id = products.id and pv.deleted_at is null), products.inventory_quantity)'
            ),
        ]);
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropIndex('products_low_stock_index');
            $table->dropColumn('stock_cached');
        });
    }
};
