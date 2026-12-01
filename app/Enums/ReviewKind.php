<?php

namespace App\Enums;

/**
 * What the customer sent. Each kind has its own files and limits; `text`
 * has no file at all.
 */
enum ReviewKind: string
{
    case SCREENSHOT = 'screenshot';
    case VOICE = 'voice';
    case VIDEO = 'video';
    case TEXT = 'text';

    /** Longest video kept, in seconds (a small margin over the stated 10). */
    public const MAX_VIDEO_SECONDS = 10.5;

    /** Most screenshots one review can hold: a long chat, not an album. */
    public const MAX_SCREENSHOTS = 10;

    /**
     * File extensions accepted for this kind.
     *
     * @return list<string>
     */
    public function extensions(): array
    {
        return match ($this) {
            self::SCREENSHOT => ['jpg', 'jpeg', 'png', 'webp'],
            self::VOICE => ['ogg', 'opus', 'oga', 'm4a', 'mp3'],
            self::VIDEO => ['mp4', 'mov'],
            self::TEXT => [],
        };
    }

    /** Largest file accepted for this kind, in kilobytes. */
    public function maxKilobytes(): int
    {
        return match ($this) {
            self::SCREENSHOT => 5 * 1024,
            self::VOICE => 10 * 1024,
            // Ten seconds filmed on a recent phone can weigh this much.
            self::VIDEO => 50 * 1024,
            self::TEXT => 0,
        };
    }
}
