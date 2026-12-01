import type { Translator } from '@/lib/i18n';
import type { Locale } from '@/types';

const DAY = 86_400_000;

const tag = (locale: Locale) => (locale === 'fr' ? 'fr-FR' : 'en-GB');

const startOfDay = (time: number): number => {
    const date = new Date(time);

    return new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
    ).getTime();
};

/** How many calendar days ago, 0 for today. */
const daysAgo = (time: number): number =>
    Math.round((startOfDay(Date.now()) - startOfDay(time)) / DAY);

/** "14:05" */
export function clock(value: string, locale: Locale): string {
    return new Intl.DateTimeFormat(tag(locale), {
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(value));
}

export function sameDay(a: string, b: string): boolean {
    return (
        startOfDay(new Date(a).getTime()) === startOfDay(new Date(b).getTime())
    );
}

/** The line between two days of a conversation. */
export function dayLabel(value: string, locale: Locale, t: Translator): string {
    const time = new Date(value).getTime();
    const ago = daysAgo(time);

    if (ago <= 0) {
        return t('Today');
    }

    if (ago === 1) {
        return t('Yesterday');
    }

    return new Intl.DateTimeFormat(tag(locale), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
    }).format(time);
}

/** The time beside a conversation in the list: shorter as it gets older. */
export function listTime(value: string, locale: Locale, t: Translator): string {
    const time = new Date(value).getTime();
    const ago = daysAgo(time);

    if (ago <= 0) {
        return clock(value, locale);
    }

    if (ago === 1) {
        return t('Yesterday');
    }

    return new Intl.DateTimeFormat(
        tag(locale),
        ago < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' },
    ).format(time);
}
