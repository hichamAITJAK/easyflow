import { FileText, Image, Mic, Video } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReviewKind, ReviewSource } from '@/types/review';

export const REVIEW_KINDS: ReviewKind[] = [
    'screenshot',
    'voice',
    'video',
    'text',
];

export const KIND_LABELS: Record<ReviewKind, string> = {
    screenshot: 'Screenshot',
    voice: 'Voice message',
    video: 'Video',
    text: 'Text',
};

/** Shorter names for the filter chips and the kind picker. */
export const KIND_SHORT_LABELS: Record<ReviewKind, string> = {
    screenshot: 'Screenshots',
    voice: 'Voice',
    video: 'Video',
    text: 'Text',
};

export const KIND_ICONS: Record<ReviewKind, LucideIcon> = {
    screenshot: Image,
    voice: Mic,
    video: Video,
    text: FileText,
};

export const REVIEW_SOURCES: ReviewSource[] = [
    'whatsapp',
    'instagram',
    'facebook',
    'phone',
    'other',
];

export const SOURCE_LABELS: Record<ReviewSource, string> = {
    whatsapp: 'WhatsApp',
    instagram: 'Instagram',
    facebook: 'Facebook',
    phone: 'Phone call',
    other: 'Other',
};

/** "0:08" */
export function formatDuration(seconds: number | null | undefined): string {
    const total = Math.max(0, Math.floor(seconds ?? 0));

    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "1.4 MB", "320 KB" */
export function formatFileSize(bytes: number): string {
    return bytes >= 1048576
        ? `${(bytes / 1048576).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** "2 hours ago", then a short date once it is over a week old. */
export function formatAgo(iso: string | null, locale: string): string {
    if (!iso) {
        return '';
    }

    const then = new Date(iso).getTime();
    const elapsed = Date.now() - then;
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const hour = 3_600_000;
    const day = 86_400_000;

    if (elapsed < hour) {
        return relative.format(
            -Math.max(1, Math.round(elapsed / 60_000)),
            'minute',
        );
    }

    if (elapsed < day) {
        return relative.format(-Math.round(elapsed / hour), 'hour');
    }

    if (elapsed < 7 * day) {
        return relative.format(-Math.round(elapsed / day), 'day');
    }

    return new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
    }).format(then);
}
