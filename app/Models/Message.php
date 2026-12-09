<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * One message of a conversation: text, one photo, an order, or a mix.
 *
 * Reached only through its conversation, which is what scopes it to a
 * business. A deleted message keeps its row (the thread shows "This
 * message was deleted"); its photo is removed from the disk.
 *
 * @property int $id
 * @property int $conversation_id
 * @property int $sender_id
 * @property string|null $body
 * @property string|null $original_body
 * @property Carbon|null $edited_at
 * @property int|null $reply_to_id
 * @property int|null $order_id
 * @property string|null $image_path
 * @property string|null $image_mime
 * @property int|null $image_size
 * @property int|null $image_width
 * @property int|null $image_height
 * @property Carbon|null $deleted_at
 * @property int|null $deleted_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['conversation_id', 'sender_id', 'body', 'original_body', 'edited_at', 'reply_to_id', 'order_id', 'image_path', 'image_mime', 'image_size', 'image_width', 'image_height', 'deleted_at', 'deleted_by'])]
class Message extends Model
{
    /** Photos live on the private disk, served only through the controller. */
    public const DISK = 'local';

    /** Messages are removed for good after this many days. */
    public const KEEP_DAYS = 15;

    /** A message can be edited for this long after it was sent. */
    public const EDIT_MINUTES = 5;

    public const MAX_LENGTH = 4000;

    /** The emojis a message can be reacted with, one per person. */
    public const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'edited_at' => 'datetime',
            'deleted_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<Conversation, $this>
     */
    public function conversation(): BelongsTo
    {
        return $this->belongsTo(Conversation::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function sender(): BelongsTo
    {
        return $this->belongsTo(User::class, 'sender_id');
    }

    /**
     * @return BelongsTo<Message, $this>
     */
    public function replyTo(): BelongsTo
    {
        return $this->belongsTo(self::class, 'reply_to_id');
    }

    /**
     * @return HasMany<MessageReaction, $this>
     */
    public function reactions(): HasMany
    {
        return $this->hasMany(MessageReaction::class);
    }

    /**
     * @return BelongsTo<Order, $this>
     */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function isDeleted(): bool
    {
        return $this->deleted_at !== null;
    }

    /** Whether the text can still be edited: a few minutes, by its sender. */
    public function editableBy(User $user): bool
    {
        return $this->sender_id === $user->id
            && ! $this->isDeleted()
            && $this->body !== null
            && $this->created_at !== null
            && $this->created_at->gt(now()->subMinutes(self::EDIT_MINUTES));
    }
}
