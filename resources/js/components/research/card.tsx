import {
    Image as ImageIcon,
    Link2,
    ListChecks,
    MessageSquare,
    UserRound,
} from 'lucide-react';
import { DueLabel, KindChip, StatusChip } from '@/components/research/ui';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useInitials } from '@/hooks/use-initials';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { ResearchKind, ResearchStatus } from '@/types/research';

/** What a research card shows, on the board and in the form's preview. */
export type CardView = {
    title: string;
    kind: ResearchKind;
    status: ResearchStatus;
    due_on: string | null;
    notes: string | null;
    cover: string | null;
    assignee: string | null;
    items_count: number;
    items_done_count: number;
    images_count: number;
    links_count: number;
    /** Left out in the form's preview: a new card has none. */
    comments_count?: number;
    is_new?: boolean;
};

export function ResearchCardView({
    card,
    showAssignee = true,
    className,
}: {
    card: CardView;
    showAssignee?: boolean;
    className?: string;
}) {
    const { t } = useTranslation();
    const getInitials = useInitials();
    const finished = card.status === 'done' || card.status === 'not_found';
    const progress =
        card.items_count > 0
            ? (card.items_done_count / card.items_count) * 100
            : 0;
    const title = card.title.trim();

    return (
        <div
            className={cn(
                'flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs',
                className,
            )}
        >
            <div className="relative h-48 flex-none overflow-hidden bg-muted">
                {card.cover ? (
                    <img
                        src={card.cover}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                    />
                ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground/40">
                        <ImageIcon className="size-9" strokeWidth={1.5} />
                    </div>
                )}
                {card.is_new && (
                    <span className="absolute top-2.5 right-2.5 inline-flex h-6 items-center rounded-full bg-[#F2602F] px-2.5 text-xs font-semibold text-white shadow-xs">
                        {t('New')}
                    </span>
                )}
            </div>

            <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    <KindChip kind={card.kind} />
                    {finished && <StatusChip status={card.status} />}
                    <DueLabel date={card.due_on} finished={finished} />
                </div>

                <p
                    dir="auto"
                    className={cn(
                        'line-clamp-2 text-sm font-semibold break-words',
                        !title && 'font-medium text-muted-foreground',
                    )}
                >
                    {title || t('Product name')}
                </p>

                {card.notes?.trim() && (
                    <p
                        dir="auto"
                        className="line-clamp-3 rounded-md border border-[#EFA22C]/30 bg-[#EFA22C]/10 px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap"
                    >
                        {card.notes.trim()}
                    </p>
                )}

                {card.items_count > 0 && (
                    <div
                        className="h-1.5 overflow-hidden rounded-full bg-muted"
                        aria-hidden
                    >
                        <div
                            className="h-full rounded-full bg-[#16A08E] transition-[width]"
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                )}

                <div className="mt-auto flex items-center gap-3 pt-1 text-xs text-muted-foreground">
                    {showAssignee &&
                        (card.assignee ? (
                            <span className="flex min-w-0 items-center gap-1.5">
                                <Avatar className="size-6">
                                    <AvatarFallback className="bg-primary/10 text-[10px] font-semibold text-primary">
                                        {getInitials(card.assignee)}
                                    </AvatarFallback>
                                </Avatar>
                                <span className="truncate">
                                    {card.assignee}
                                </span>
                            </span>
                        ) : (
                            <span className="flex items-center gap-1">
                                <UserRound className="size-3.5" />—
                            </span>
                        ))}
                    <span className="ml-auto flex items-center gap-2.5 tabular-nums">
                        {card.items_count > 0 && (
                            <Count icon={ListChecks} label={t('Checklist')}>
                                {card.items_done_count}/{card.items_count}
                            </Count>
                        )}
                        {card.images_count > 0 && (
                            <Count icon={ImageIcon} label={t('Photos')}>
                                {card.images_count}
                            </Count>
                        )}
                        {card.links_count > 0 && (
                            <Count icon={Link2} label={t('Links')}>
                                {card.links_count}
                            </Count>
                        )}
                        {card.comments_count !== undefined && (
                            <Count icon={MessageSquare} label={t('Comments')}>
                                {card.comments_count}
                            </Count>
                        )}
                    </span>
                </div>
            </div>
        </div>
    );
}

function Count({
    icon: Icon,
    label,
    children,
}: {
    icon: typeof ListChecks;
    label: string;
    children: React.ReactNode;
}) {
    return (
        <span className="flex items-center gap-1" title={label}>
            <Icon className="size-3.5" />
            {children}
            <span className="sr-only">{label}</span>
        </span>
    );
}
