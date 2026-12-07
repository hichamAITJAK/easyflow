<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * What the platform owes a creatives editor for one validated content
 * request.
 *
 * Deliberately not a CommissionLedgerEntry and not business-scoped: the
 * super admin pays editors, so nothing here may ever appear in a
 * business's commissions, invoices or finance pages.
 *
 * @property int $id
 * @property int|null $editor_id
 * @property int|null $content_request_id
 * @property int|null $creative_invoice_id
 * @property string $amount
 * @property string|null $description
 * @property Carbon|null $paid_at
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
#[Fillable(['editor_id', 'content_request_id', 'creative_invoice_id', 'amount', 'description', 'paid_at'])]
class CreativeCommission extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'paid_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'editor_id');
    }

    /** @return BelongsTo<CreativeInvoice, $this> */
    public function invoice(): BelongsTo
    {
        return $this->belongsTo(CreativeInvoice::class, 'creative_invoice_id');
    }

    /** @return BelongsTo<ContentRequest, $this> */
    public function contentRequest(): BelongsTo
    {
        return $this->belongsTo(ContentRequest::class);
    }
}
