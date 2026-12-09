<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * An image of a research card, or of one of its comments. On the private
 * disk, served only by ResearchController::file to the card's people.
 *
 * @property int $id
 * @property int $research_task_id
 * @property int|null $research_task_comment_id
 * @property string $path
 * @property string $original_name
 * @property string|null $mime_type
 * @property int $size
 * @property int $position
 */
#[Fillable(['research_task_id', 'research_task_comment_id', 'path', 'original_name', 'mime_type', 'size', 'position'])]
class ResearchTaskFile extends Model
{
    public const DISK = 'local';

    protected function casts(): array
    {
        return [
            'size' => 'integer',
            'position' => 'integer',
        ];
    }

    /** @return BelongsTo<ResearchTask, $this> */
    public function task(): BelongsTo
    {
        return $this->belongsTo(ResearchTask::class, 'research_task_id');
    }
}
