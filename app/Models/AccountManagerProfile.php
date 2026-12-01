<?php

namespace App\Models;

use App\Enums\CommissionPaymentMode;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * How the platform pays one account manager: a salary, a commission on
 * each delivered order of his businesses, or both. The commission amount
 * itself is set per business (businesses.account_manager_commission).
 *
 * @property int $id
 * @property int $user_id
 * @property CommissionPaymentMode $payment_mode
 * @property string|null $salary_amount
 * @property string|null $salary_period
 */
#[Fillable(['user_id', 'payment_mode', 'salary_amount', 'salary_period'])]
class AccountManagerProfile extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'payment_mode' => CommissionPaymentMode::class,
            'salary_amount' => 'decimal:2',
        ];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
