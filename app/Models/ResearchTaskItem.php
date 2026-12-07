<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One checklist line of a research card, ticked by either side.
 *
 * @property int $id
 * @property int $research_task_id
 * @property string $body
 * @property int $position
 * @property Carbon|null $done_at
 * @property int|null $done_by
 */
#[Fillable(['research_task_id', 'body', 'position', 'done_at', 'done_by'])]
class ResearchTaskItem extends Model
{
    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'done_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<ResearchTask, $this> */
    public function task(): BelongsTo
    {
        return $this->belongsTo(ResearchTask::class, 'research_task_id');
    }

    /** @return BelongsTo<User, $this> */
    public function doneBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'done_by');
    }
}
