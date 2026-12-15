<?php

namespace App\Models;

use App\Models\Scopes\BusinessScope;
use Database\Factories\ProductFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * @property int $id
 * @property int $business_id
 * @property int|null $store_id
 * @property string|null $external_product_id
 * @property string $name
 * @property string|null $sku
 * @property string|null $description
 * @property string|null $description_html
 * @property float|null $price
 * @property int|null $inventory_quantity
 * @property int|null $stock_cached
 * @property string|null $public_url
 * @property string|null $thumbnail
 * @property array<int, string>|null $tags
 * @property bool|null $status
 * @property bool $is_active
 * @property bool $is_test
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['business_id', 'store_id', 'external_product_id', 'name', 'sku', 'description', 'description_html', 'price', 'inventory_quantity', 'stock_managed_locally', 'public_url', 'thumbnail', 'tags', 'status', 'is_active', 'is_test'])]
#[ScopedBy([BusinessScope::class])]
class Product extends Model
{
    /** @use HasFactory<ProductFactory> */
    use HasFactory, SoftDeletes;

    /** Below this many units a product is low on stock (products page, dashboard). */
    public const LOW_STOCK_THRESHOLD = 10;

    /**
     * Units on hand, as the products table shows them: the variants' total
     * when it has variants, else its own count. Null when stock is not
     * tracked, which never counts as low.
     *
     * Only refreshStockCache() and the backfill migration evaluate this —
     * queries read the indexed `stock_cached` column it maintains instead,
     * so the low-stock filter never scans the whole products table.
     */
    public const STOCK_SQL = 'coalesce((select sum(pv.inventory_quantity) from product_variants pv where pv.product_id = products.id and pv.deleted_at is null), products.inventory_quantity)';

    /**
     * Keep stock_cached in step with the product's own count; variant-level
     * changes do the same through ProductVariant::booted(). Bulk writes that
     * skip model events (query-builder deletes) must call
     * refreshStockCache() themselves.
     */
    protected static function booted(): void
    {
        static::saved(function (self $product) {
            if ($product->wasRecentlyCreated || $product->wasChanged('inventory_quantity')) {
                self::refreshStockCache($product->id);
            }
        });
    }

    /**
     * Recompute stock_cached for the given products in one UPDATE. Uses the
     * query builder on purpose: no model events, so the saved() hook above
     * can never recurse.
     */
    public static function refreshStockCache(int ...$ids): void
    {
        if ($ids === []) {
            return;
        }

        DB::table('products')
            ->whereIn('id', $ids)
            ->update(['stock_cached' => DB::raw(self::STOCK_SQL)]);
    }

    /**
     * @param  Builder<self>  $query
     */
    #[Scope]
    protected function lowStock(Builder $query): void
    {
        // stock_cached is NULL for untracked stock, which `<` excludes.
        $query->where('products.stock_cached', '<', self::LOW_STOCK_THRESHOLD);
    }

    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'inventory_quantity' => 'integer',
            'stock_cached' => 'integer',
            'stock_managed_locally' => 'boolean',
            'tags' => 'array',
            'status' => 'boolean',
            'is_active' => 'boolean',
            'is_test' => 'boolean',
        ];
    }

    /** @return BelongsTo<Business, $this> */
    public function business(): BelongsTo
    {
        return $this->belongsTo(Business::class);
    }

    /** @return BelongsTo<Store, $this> */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    /** @return HasMany<AgentScope, $this> */
    public function agentScopes(): HasMany
    {
        return $this->hasMany(AgentScope::class);
    }

    /** @return HasMany<OrderItem, $this> */
    public function orderItems(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    /** @return HasMany<ProductOption, $this> */
    public function options(): HasMany
    {
        return $this->hasMany(ProductOption::class);
    }

    /** @return HasMany<ProductVariant, $this> */
    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class);
    }

    /**
     * A manually-added product's image gallery, ordered by position. The
     * image at position 0 doubles as `thumbnail` (kept in sync by
     * ProductImageWriter) — never eager-load both to redundantly render the
     * same first image twice.
     *
     * @return HasMany<ProductImage, $this>
     */
    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class)->orderBy('position');
    }

    /**
     * Resolve the thumbnail's public URL from its stored value: a manually
     * uploaded file lives on the public storage disk as a relative path
     * (e.g. "product-images/xyz.jpg"), while a synced product's thumbnail is
     * already the platform's own absolute URL — passed through unchanged.
     *
     * @return Attribute<string, never>
     */
    protected function thumbnail(): Attribute
    {
        return Attribute::make(
            get: fn (?string $value) => match (true) {
                $value === null => null,
                str_starts_with($value, 'http://'), str_starts_with($value, 'https://') => $value,
                default => '/storage/'.$value,
            },
        );
    }
}
