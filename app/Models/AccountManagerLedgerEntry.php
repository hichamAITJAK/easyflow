<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One line of what the platform owes an account manager.
 *
 * Deliberately not a CommissionLedgerEntry and not business-scoped: the
 * platform pays him, so nothing here may ever appear in a business's own
 * commissions, finance or profit pages.
 *
 * Amounts are signed. A `commission` adds the business's rate when one of
 * its orders is delivered; a `reversal` takes it back when that order
 * later comes back; a `salary` records a salary paid.
 *
 * @property int $id
 * @property int $account_manager_id
 * @property int|null $business_id
 * @property int|null $order_id
 * @property string $entry_type
 * @property string $amount
 * @property string|null $note
 * @property Carbon|null $paid_at
 */
#[Fillable(['account_manager_id', 'business_id', 'order_id', 'entry_type', 'amount', 'note', 'paid_at'])]
class AccountManagerLedgerEntry extends Model
{
    public const COMMISSION = 'commission';

    public const REVERSAL = 'reversal';

    public const SALARY = 'salary';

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

    /**
     * @return BelongsTo<User, $this>
     */
    public function accountManager(): BelongsTo
    {
        return $this->belongsTo(User::class, 'account_manager_id');
    }

    /**
     * @return BelongsTo<Business, $this>
     */
    public function business(): BelongsTo
    {
        return $this->belongsTo(Business::class);
    }
}
