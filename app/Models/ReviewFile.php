<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One file of a review: a screenshot, the voice message or the video.
 *
 * Stored on the private disk and only ever served through
 * ReviewController::file, which checks the reader's business: a chat
 * screenshot shows the customer's name, number and photo.
 *
 * @property int $id
 * @property int $review_id
 * @property string $path
 * @property string $original_name
 * @property string|null $mime_type
 * @property int $size
 * @property string|null $duration
 * @property int $position
 */
#[Fillable(['review_id', 'path', 'original_name', 'mime_type', 'size', 'duration', 'position'])]
class ReviewFile extends Model
{
    /** The disk review files live on. Private on purpose. */
    public const DISK = 'local';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'size' => 'integer',
            'duration' => 'float',
            'position' => 'integer',
        ];
    }

    /**
     * @return BelongsTo<Review, $this>
     */
    public function review(): BelongsTo
    {
        return $this->belongsTo(Review::class);
    }
}
