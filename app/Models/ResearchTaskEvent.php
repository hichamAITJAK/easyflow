<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Something that happened to a research card: created, moved, found (with
 * what was found), not found (with why), reopened. Written only by
 * ResearchService; shown in the card's comment timeline.
 *
 * @property int $id
 * @property int $research_task_id
 * @property int|null $user_id
 * @property string $type created|status|found|not_found|reopened
 * @property string|null $status
 * @property array<string, mixed>|null $data
 * @property Carbon $created_at
 */
#[Fillable(['research_task_id', 'user_id', 'type', 'status', 'data', 'created_at'])]
class ResearchTaskEvent extends Model
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return [
            'data' => 'array',
            'created_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
