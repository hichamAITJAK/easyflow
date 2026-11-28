<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of a courier's public price list: what delivering to a city
 * costs when the parcel is collected from a given pickup city.
 *
 * @property int $id
 * @property int $courier_id
 * @property string $pickup_key
 * @property string $city_key
 * @property string $city_name
 * @property string|null $delivery_fee
 * @property string|null $return_fee
 */
#[Fillable(['courier_id', 'pickup_key', 'city_key', 'city_name', 'delivery_fee', 'return_fee'])]
class CourierCityRate extends Model
{
    protected function casts(): array
    {
        return [
            'delivery_fee' => 'decimal:2',
            'return_fee' => 'decimal:2',
        ];
    }

    /** @return BelongsTo<DeliveryCourrier, $this> */
    public function courier(): BelongsTo
    {
        return $this->belongsTo(DeliveryCourrier::class, 'courier_id');
    }
}
