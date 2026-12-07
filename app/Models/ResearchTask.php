<?php

namespace App\Models;

use App\Enums\ResearchNotFoundReason;
use App\Enums\ResearchTaskKind;
use App\Enums\ResearchTaskStatus;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * A product research card: the super admin asks a fulfilment manager to
 * find a product, to test it or to make a sample. Platform-wide (no
 * business). Only ResearchService writes it.
 *
 * @property int $id
 * @property string $title
 * @property string|null $description
 * @property string|null $notes
 * @property ResearchTaskKind $kind
 * @property ResearchTaskStatus $status
 * @property Carbon|null $due_on
 * @property array<int, string>|null $links
 * @property int|null $assignee_id
 * @property int|null $created_by
 * @property Carbon|null $completed_at
 * @property string|null $result_price
 * @property string|null $result_supplier
 * @property int|null $result_delivery_days
 * @property string|null $result_note
 * @property ResearchNotFoundReason|null $not_found_reason
 * @property string|null $not_found_details
 * @property Carbon|null $activity_at
 * @property int|null $activity_by
 * @property Carbon|null $admin_seen_at
 * @property Carbon|null $assignee_seen_at
 * @property Carbon $created_at
 * @property-read int|null $items_count
 * @property-read int|null $items_done_count
 * @property-read int|null $comments_count
 * @property-read int|null $images_count
 */
#[Fillable(['title', 'description', 'notes', 'kind', 'status', 'due_on', 'links', 'assignee_id', 'created_by', 'completed_at', 'result_price', 'result_supplier', 'result_delivery_days', 'result_note', 'not_found_reason', 'not_found_details', 'activity_at', 'activity_by', 'admin_seen_at', 'assignee_seen_at'])]
class ResearchTask extends Model
{
    protected function casts(): array
    {
        return [
            'kind' => ResearchTaskKind::class,
            'status' => ResearchTaskStatus::class,
            'due_on' => 'date',
            'links' => 'array',
            'completed_at' => 'datetime',
            'result_price' => 'decimal:2',
            'result_delivery_days' => 'integer',
            'not_found_reason' => ResearchNotFoundReason::class,
            'activity_at' => 'datetime',
            'admin_seen_at' => 'datetime',
            'assignee_seen_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assignee_id');
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return HasMany<ResearchTaskItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(ResearchTaskItem::class)->orderBy('position')->orderBy('id');
    }

    /** @return HasMany<ResearchTaskComment, $this> */
    public function comments(): HasMany
    {
        return $this->hasMany(ResearchTaskComment::class)->orderBy('id');
    }

    /** @return HasMany<ResearchTaskEvent, $this> */
    public function events(): HasMany
    {
        return $this->hasMany(ResearchTaskEvent::class)->orderBy('created_at')->orderBy('id');
    }

    /**
     * All files, the card's and its comments'.
     *
     * @return HasMany<ResearchTaskFile, $this>
     */
    public function files(): HasMany
    {
        return $this->hasMany(ResearchTaskFile::class);
    }

    /**
     * The card's own images, not those posted in comments.
     *
     * @return HasMany<ResearchTaskFile, $this>
     */
    public function images(): HasMany
    {
        return $this->hasMany(ResearchTaskFile::class)
            ->whereNull('research_task_comment_id')
            ->orderBy('position')
            ->orderBy('id');
    }
}
