<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * A comment on a research card: text, photos, or both.
 *
 * @property int $id
 * @property int $research_task_id
 * @property int|null $user_id
 * @property string|null $body
 * @property Carbon|null $edited_at
 * @property Carbon $created_at
 */
#[Fillable(['research_task_id', 'user_id', 'body', 'edited_at'])]
class ResearchTaskComment extends Model
{
    protected function casts(): array
    {
        return ['edited_at' => 'datetime'];
    }

    /** @return BelongsTo<ResearchTask, $this> */
    public function task(): BelongsTo
    {
        return $this->belongsTo(ResearchTask::class, 'research_task_id');
    }

    /** @return BelongsTo<User, $this> */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** @return HasMany<ResearchTaskFile, $this> */
    public function files(): HasMany
    {
        return $this->hasMany(ResearchTaskFile::class)->orderBy('position')->orderBy('id');
    }
}
