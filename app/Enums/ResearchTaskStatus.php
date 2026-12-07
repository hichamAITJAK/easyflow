<?php

namespace App\Enums;

/** A research card: to do → in progress → done or not found (and back). */
enum ResearchTaskStatus: string
{
    case TODO = 'todo';
    case IN_PROGRESS = 'in_progress';
    case DONE = 'done';
    case NOT_FOUND = 'not_found';

    public function isFinished(): bool
    {
        return $this === self::DONE || $this === self::NOT_FOUND;
    }
}
