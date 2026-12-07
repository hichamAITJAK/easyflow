import {
    CalendarClock,
    FlaskConical,
    Globe,
    PackageOpen,
    Play,
    Store,
} from 'lucide-react';
import { useTranslation } from '@/hooks/use-translation';
import { formatCalendarDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type {
    ResearchKind,
    ResearchNotFoundReason,
    ResearchStatus,
} from '@/types/research';

export const STATUS_ORDER: ResearchStatus[] = [
    'todo',
    'in_progress',
    'done',
    'not_found',
];

export const STATUS_META: Record<
    ResearchStatus,
    { label: string; dot: string; chip: string }
> = {
    todo: {
        label: 'To do',
        dot: 'bg-muted-foreground/60',
        chip: 'bg-muted text-muted-foreground',
    },
    in_progress: {
        label: 'In progress',
        dot: 'bg-[#2F6FEB]',
        chip: 'bg-[#2F6FEB]/10 text-[#1F56C4] dark:text-[#8DB2FF]',
    },
    done: {
        label: 'Found',
        dot: 'bg-[#16A08E]',
        chip: 'bg-[#16A08E]/12 text-[#0C7D6F] dark:text-[#5FD3C2]',
    },
    not_found: {
        label: 'Not found',
        dot: 'bg-[#B3281D]',
        chip: 'bg-[#B3281D]/10 text-[#B3281D] dark:text-[#F08A80]',
    },
};

export function StatusChip({
    status,
    className,
}: {
    status: ResearchStatus;
    className?: string;
}) {
    const { t } = useTranslation();
    const meta = STATUS_META[status];

    return (
        <span
            className={cn(
                'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
                meta.chip,
                className,
            )}
        >
            <span className={cn('size-1.5 rounded-full', meta.dot)} />
            {t(meta.label)}
        </span>
    );
}

export const KIND_LABEL: Record<ResearchKind, string> = {
    test: 'Test product',
    sample: 'Sample',
};

export function KindChip({
    kind,
    className,
}: {
    kind: ResearchKind;
    className?: string;
}) {
    const { t } = useTranslation();
    const Icon = kind === 'test' ? FlaskConical : PackageOpen;

    return (
        <span
            className={cn(
                'inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap',
                kind === 'test'
                    ? 'bg-primary/10 text-primary'
                    : 'bg-[#EFA22C]/15 text-[#A87110] dark:text-[#F4C26B]',
                className,
            )}
        >
            <Icon className="size-3.5" />
            {t(KIND_LABEL[kind])}
        </span>
    );
}

/** Whole days from today to a calendar date (negative when past). */
export function daysUntil(date: string): number {
    const [y, m, d] = date.split('-').map(Number);
    const due = Date.UTC(y, m - 1, d);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

    return Math.round((due - today) / 86_400_000);
}

/**
 * The due date, coloured by how close it is. A finished card shows the
 * plain date: late or not no longer matters.
 */
export function DueLabel({
    date,
    finished = false,
    className,
}: {
    date: string | null;
    finished?: boolean;
    className?: string;
}) {
    const { t } = useTranslation();

    if (!date) {
        return null;
    }

    const days = daysUntil(date);
    const formatted = formatCalendarDate(date, {
        month: 'short',
        day: 'numeric',
    });
    const tone = finished
        ? 'text-muted-foreground'
        : days < 0
          ? 'text-[#B3281D] dark:text-[#F08A80]'
          : days <= 2
            ? 'text-[#A87110] dark:text-[#F4C26B]'
            : 'text-muted-foreground';
    const hint = finished
        ? null
        : days < 0
          ? t('Late by :count d', { count: -days })
          : days === 0
            ? t('Due today')
            : days === 1
              ? t('Due tomorrow')
              : null;

    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 text-xs font-medium tabular-nums',
                tone,
                className,
            )}
        >
            <CalendarClock className="size-3.5" />
            {formatted}
            {hint && <span>· {hint}</span>}
        </span>
    );
}

/** Where a link goes: a supplier, a video or another website. */
export type LinkKind = 'supplier' | 'video' | 'site';

export function linkInfo(link: string): {
    host: string;
    kind: LinkKind;
    path: string;
} {
    try {
        const url = new URL(link);
        const host = url.hostname.replace(/^www\./, '');
        const kind: LinkKind =
            /aliexpress|alibaba|temu|1688|made-in-china|dhgate/.test(host)
                ? 'supplier'
                : /tiktok|youtube|youtu\.be|instagram|facebook|fb\.watch|snapchat/.test(
                        host,
                    )
                  ? 'video'
                  : 'site';

        const path = url.pathname === '/' ? '' : url.pathname;

        return { host, kind, path: path + url.search };
    } catch {
        return { host: link, kind: 'site', path: '' };
    }
}

export const LINK_KIND: Record<
    LinkKind,
    { label: string; icon: typeof Globe; className: string }
> = {
    supplier: {
        label: 'Supplier',
        icon: Store,
        className: 'bg-[#F2602F]/12 text-[#B3410E] dark:text-[#FDBA8C]',
    },
    video: {
        label: 'Video',
        icon: Play,
        className: 'bg-[#BE123C]/10 text-[#BE123C] dark:text-[#FDA4AF]',
    },
    site: {
        label: 'Website',
        icon: Globe,
        className: 'bg-[#2F6FEB]/10 text-[#1F56C4] dark:text-[#8DB2FF]',
    },
};

/** Why a product was not found, as shown to people. */
export const NOT_FOUND_REASONS: Record<ResearchNotFoundReason, string> = {
    no_supplier: 'No supplier found',
    price_too_high: 'Price too high',
    bad_quality: 'Bad quality',
    out_of_stock: 'Out of stock',
    other: 'Other',
};
