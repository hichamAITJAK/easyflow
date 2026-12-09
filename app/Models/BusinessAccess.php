<?php

namespace App\Models;

use App\Enums\AccessKind;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One login of a business: a courier account, a store, a bank account,
 * an email... Written by the super admin, read by the account manager of
 * the business. The business's own people never reach it.
 *
 * No BusinessScope on purpose: only platform staff read these, from their
 * own pages, about a business they name in the URL. With a business open
 * the scope would narrow those reads to the open one. Every query names
 * its business itself.
 *
 * @property int $id
 * @property int $business_id
 * @property AccessKind $kind
 * @property string $label
 * @property string|null $url
 * @property string|null $login
 * @property string|null $secret
 * @property string|null $notes
 * @property int|null $created_by
 * @property int|null $updated_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['business_id', 'kind', 'label', 'url', 'login', 'secret', 'notes', 'created_by', 'updated_by'])]
#[Hidden(['login', 'secret', 'notes'])]
class BusinessAccess extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'kind' => AccessKind::class,
            'login' => 'encrypted',
            'secret' => 'encrypted',
            'notes' => 'encrypted',
        ];
    }

    /**
     * @return BelongsTo<Business, $this>
     */
    public function business(): BelongsTo
    {
        return $this->belongsTo(Business::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
