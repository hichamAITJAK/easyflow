<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * An invoice the platform issues a creatives editor for some of his pay
 * lines. Not an Invoice: those belong to a business and its agents.
 *
 * @property int $id
 * @property int|null $user_id
 * @property string $invoice_number
 * @property Carbon $period_start
 * @property Carbon $period_end
 * @property string $total_amount
 * @property string $status
 * @property string|null $notes
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
#[Fillable(['user_id', 'invoice_number', 'period_start', 'period_end', 'total_amount', 'status', 'notes'])]
class CreativeInvoice extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'period_start' => 'date',
            'period_end' => 'date',
            'total_amount' => 'decimal:2',
        ];
    }

    /**
     * The editor it was issued to.
     *
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<CreativeCommission, $this> */
    public function commissions(): HasMany
    {
        return $this->hasMany(CreativeCommission::class);
    }
}
