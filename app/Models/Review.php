<?php

namespace App\Models;

use App\Enums\ReviewKind;
use App\Models\Scopes\BusinessScope;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * One customer review, kept against a product as proof and as material
 * for ads. Internal only: never shown to customers.
 *
 * @property int $id
 * @property int $business_id
 * @property int $product_id
 * @property int|null $order_id
 * @property ReviewKind $kind
 * @property string|null $text
 * @property string|null $transcript
 * @property string|null $customer_name
 * @property string|null $customer_city
 * @property string $source
 * @property string|null $note
 * @property bool $consent
 * @property int|null $created_by
 * @property Carbon|null $created_at
 */
#[Fillable(['business_id', 'product_id', 'order_id', 'kind', 'text', 'transcript', 'customer_name', 'customer_city', 'source', 'note', 'consent', 'created_by'])]
#[ScopedBy([BusinessScope::class])]
class Review extends Model
{
    public const SOURCES = ['whatsapp', 'instagram', 'facebook', 'phone', 'other'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'kind' => ReviewKind::class,
            'consent' => 'boolean',
        ];
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /**
     * @return BelongsTo<Order, $this>
     */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /**
     * Who saved it.
     *
     * @return BelongsTo<User, $this>
     */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * @return HasMany<ReviewFile, $this>
     */
    public function files(): HasMany
    {
        return $this->hasMany(ReviewFile::class)->orderBy('position');
    }
}
