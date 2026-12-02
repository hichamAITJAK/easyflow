<?php

namespace App\Models;

use App\Models\Scopes\BusinessScope;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

/**
 * A conversation between two people. Never a group. It belongs to the
 * business of whichever of the two is a business's own person, and to
 * none between the super admin and an account manager (see TeamChat).
 *
 * The pair is stored smaller user id first (user_low_id, user_high_id),
 * which is what makes "one conversation per pair" a database rule.
 *
 * @property int $id
 * @property int|null $business_id
 * @property int $user_low_id
 * @property int $user_high_id
 * @property int $low_last_read_id
 * @property int $high_last_read_id
 * @property Carbon|null $last_message_at
 * @property Carbon|null $created_at
 */
#[Fillable(['business_id', 'user_low_id', 'user_high_id', 'low_last_read_id', 'high_last_read_id', 'last_message_at'])]
#[ScopedBy([BusinessScope::class])]
class Conversation extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'business_id' => 'integer',
            'low_last_read_id' => 'integer',
            'high_last_read_id' => 'integer',
            'last_message_at' => 'datetime',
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
    public function userLow(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_low_id');
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function userHigh(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_high_id');
    }

    /**
     * @return HasMany<Message, $this>
     */
    public function messages(): HasMany
    {
        return $this->hasMany(Message::class);
    }

    /**
     * @return HasOne<Message, $this>
     */
    public function latestMessage(): HasOne
    {
        return $this->hasOne(Message::class)->latestOfMany();
    }

    /**
     * Conversations this person takes part in.
     *
     * @param  Builder<Conversation>  $query
     */
    public function scopeOf(Builder $query, User $user): void
    {
        $query->where(fn (Builder $query) => $query
            ->where('user_low_id', $user->id)
            ->orWhere('user_high_id', $user->id));
    }

    public function has(User $user): bool
    {
        return $this->user_low_id === $user->id || $this->user_high_id === $user->id;
    }

    /** The other person, as seen by one of the two. */
    public function otherId(User $user): int
    {
        return $this->user_low_id === $user->id ? $this->user_high_id : $this->user_low_id;
    }

    /** The column holding the last message this person has read. */
    public function readColumn(User $user): string
    {
        return $this->user_low_id === $user->id ? 'low_last_read_id' : 'high_last_read_id';
    }

    public function lastReadId(User $user): int
    {
        return (int) $this->getAttribute($this->readColumn($user));
    }
}
