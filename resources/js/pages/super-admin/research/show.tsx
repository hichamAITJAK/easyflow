import { Head, Link, router, usePoll } from '@inertiajs/react';
import {
    AlignLeft,
    ArrowLeft,
    CalendarClock,
    Check,
    Copy,
    ExternalLink,
    FlaskConical,
    ListChecks,
    Link2,
    MessageSquare,
    PackageOpen,
    Pencil,
    StickyNote,
    Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { CommentsPanel } from '@/components/research/comments';
import { Gallery, Lightbox } from '@/components/research/gallery';
import {
    OutcomeBox,
    ProgressBar,
    StatusActions,
    StatusDialogs,
    StatusStepper,
    isFinished,
    useStatusFlow,
} from '@/components/research/status';
import { TaskFormDialog } from '@/components/research/task-form';
import {
    KIND_LABEL,
    LINK_KIND,
    daysUntil,
    linkInfo,
} from '@/components/research/ui';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useInitials } from '@/hooks/use-initials';
import { useTranslation } from '@/hooks/use-translation';
import ManagerLayout from '@/layouts/manager/layout';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { formatCalendarDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { index as fulfilmentIndex } from '@/routes/fulfilment-manager/research';
import { toggle as toggleItemRoute } from '@/routes/research/items';
import { destroy, index as adminIndex } from '@/routes/super-admin/research';
import type {
    ResearchFile,
    ResearchItem,
    ResearchManager,
    ResearchTask,
} from '@/types/research';

type Props = {
    scope: 'fulfilment' | null;
    task: ResearchTask;
    canEdit: boolean;
    managers: ResearchManager[];
};

const dateLocale = (locale: string) => (locale === 'fr' ? 'fr-FR' : 'en-GB');

/**
 * One research card, for the fulfilment manager working it and the super
 * admin who wrote it: what to find (photos, checklist, description,
 * links), where it stands, and the conversation beside it. On a phone the
 * details and the comments are two tabs, with the next move pinned below.
 */
export default function ResearchShow({
    scope,
    task,
    canEdit,
    managers,
}: Props) {
    const { t } = useTranslation();
    const admin = scope === null;
    const Layout = admin ? SuperAdminLayout : ManagerLayout;
    const flow = useStatusFlow(task);
    const [editing, setEditing] = useState(false);
    const [tab, setTab] = useState<'details' | 'comments'>('details');
    const [viewer, setViewer] = useState<{
        images: ResearchFile[];
        index: number;
    } | null>(null);

    // New comments and moves from the other side, without a reload.
    usePoll(20_000, { only: ['task'] });

    const creator = task.creator?.name ?? t('Deleted user');
    const other = admin ? (task.assignee?.name ?? t('Deleted user')) : creator;

    return (
        <Layout fullWidth>
            <Head title={task.title} />

            <div className="mx-auto max-w-7xl pb-24 lg:pb-0">
                <div className="flex items-center justify-between gap-3">
                    <Link
                        href={admin ? adminIndex() : fulfilmentIndex()}
                        className="-ml-1 inline-flex h-10 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <ArrowLeft className="size-4.5" />
                        {t('Product research')}
                    </Link>
                    {canEdit && (
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                onClick={() => setEditing(true)}
                            >
                                <Pencil />
                                {t('Edit')}
                            </Button>
                            <DeleteButton task={task} />
                        </div>
                    )}
                </div>

                <Header task={task} admin={admin} flow={flow} />

                <Tabs
                    value={tab}
                    onValueChange={(value: string) =>
                        setTab(value === 'comments' ? 'comments' : 'details')
                    }
                    className="sticky top-2 z-20 mt-3 lg:hidden"
                >
                    <TabsList className="h-12! w-full rounded-xl p-1">
                        <TabsTrigger
                            value="details"
                            className="rounded-[10px] font-bold"
                        >
                            <ListChecks />
                            {t('Details')}
                        </TabsTrigger>
                        <TabsTrigger
                            value="comments"
                            className="rounded-[10px] font-bold"
                        >
                            <MessageSquare />
                            {t('Comments')}
                            {task.comments.length > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground tabular-nums">
                                    {task.comments.length}
                                </span>
                            )}
                        </TabsTrigger>
                    </TabsList>
                </Tabs>

                <div className="mt-3 grid items-start gap-5 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_390px]">
                    <div
                        className={cn(
                            'flex min-w-0 flex-col gap-4',
                            tab !== 'details' && 'max-lg:hidden',
                        )}
                    >
                        <Details
                            task={task}
                            creator={creator}
                            onOpenPhotos={(images, index) =>
                                setViewer({ images, index })
                            }
                        />
                    </div>

                    <aside
                        className={cn(
                            'h-[calc(100dvh-11rem)] min-h-[420px] lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)] lg:min-h-[460px]',
                            tab !== 'comments' && 'max-lg:hidden',
                        )}
                    >
                        <CommentsPanel
                            task={task}
                            className="h-full"
                            onOpenPhotos={(images, index) =>
                                setViewer({ images, index })
                            }
                        />
                    </aside>
                </div>
            </div>

            {tab === 'details' && (
                <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-background/95 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
                    <StatusActions task={task} flow={flow} className="h-12" />
                </div>
            )}

            <Lightbox
                images={viewer?.images ?? []}
                index={viewer?.index ?? null}
                title={task.title}
                onIndex={(index) =>
                    setViewer((current) =>
                        current ? { ...current, index } : current,
                    )
                }
                onClose={() => setViewer(null)}
            />

            <StatusDialogs task={task} flow={flow} other={other} />

            {canEdit && (
                <TaskFormDialog
                    open={editing}
                    onOpenChange={setEditing}
                    managers={managers}
                    task={task}
                />
            )}
        </Layout>
    );
}

/** Kind, due date, name, who asked, the next move, the status steps. */
function Header({
    task,
    admin,
    flow,
}: {
    task: ResearchTask;
    admin: boolean;
    flow: ReturnType<typeof useStatusFlow>;
}) {
    const { t, locale } = useTranslation();
    const getInitials = useInitials();
    const creator = task.creator?.name ?? t('Deleted user');
    const asked = new Date(task.created_at);
    const askedOn = `${asked.toLocaleDateString(dateLocale(locale), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    })}, ${asked.toLocaleTimeString(dateLocale(locale), {
        hour: '2-digit',
        minute: '2-digit',
    })}`;

    // Who closed it and when, from the timeline.
    const closing = [...(task.events ?? [])]
        .reverse()
        .find((event) => event.type === 'found');
    const finder = closing
        ? `${closing.mine ? t('You') : (closing.by?.name ?? t('Deleted user'))} · ${new Date(
              closing.at,
          ).toLocaleDateString(dateLocale(locale), {
              day: 'numeric',
              month: 'short',
          })}`
        : null;

    return (
        <section className="mt-1.5 overflow-hidden rounded-[18px] border border-border bg-card">
            <div className="flex flex-wrap items-start gap-x-6 gap-y-4 px-4 py-3.5 lg:px-5 lg:py-4.5">
                <div className="min-w-0 flex-[1_1_440px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span
                            className={cn(
                                'inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap',
                                task.kind === 'test'
                                    ? 'bg-primary/10 text-primary'
                                    : 'bg-[#E0EEFB] text-[#1D4ED8] dark:bg-[#1D4ED8]/20 dark:text-[#93B4FF]',
                            )}
                        >
                            {task.kind === 'test' ? (
                                <FlaskConical className="size-3.5" />
                            ) : (
                                <PackageOpen className="size-3.5" />
                            )}
                            {t(KIND_LABEL[task.kind])}
                        </span>
                        <DueChip
                            date={task.due_on}
                            finished={isFinished(task.status)}
                        />
                    </div>

                    <h1
                        dir="auto"
                        className="mt-2.5 mb-2 text-[22px] leading-tight font-semibold tracking-tight break-words lg:text-[26px]"
                    >
                        {task.title}
                    </h1>

                    <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                        <span
                            aria-hidden="true"
                            className="flex size-7 flex-none items-center justify-center rounded-full bg-primary/12 text-[11px] font-bold text-primary"
                        >
                            {getInitials(
                                admin ? (task.assignee?.name ?? '?') : creator,
                            )}
                        </span>
                        {admin ? (
                            <span>
                                {t('Given to')}{' '}
                                <b className="font-semibold text-foreground">
                                    {task.assignee?.name ?? t('Deleted user')}
                                </b>
                            </span>
                        ) : (
                            <span>
                                {t('Asked by')}{' '}
                                <b className="font-semibold text-foreground">
                                    {creator}
                                </b>
                            </span>
                        )}
                        <span className="text-border">·</span>
                        <time dateTime={task.created_at}>{askedOn}</time>
                        {!admin && (
                            <>
                                <span className="text-border">·</span>
                                <span>{t('Assigned to you')}</span>
                            </>
                        )}
                    </div>
                </div>

                <div className="ml-auto hidden flex-wrap items-center gap-2 lg:flex">
                    <StatusActions task={task} flow={flow} />
                </div>
            </div>

            <StatusStepper task={task} flow={flow} />
            <OutcomeBox task={task} finder={finder} />
        </section>
    );
}

function DueChip({
    date,
    finished,
}: {
    date: string | null;
    finished: boolean;
}) {
    const { t } = useTranslation();
    let label = t('No due date');
    let tone = 'bg-muted text-muted-foreground';

    if (date) {
        const days = daysUntil(date);
        const formatted = formatCalendarDate(date, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
        });

        if (finished || days > 1) {
            label = t('Due :date', { date: formatted });

            if (!finished) {
                label += ` · ${t('in :count days', { count: days })}`;
                tone =
                    days <= 3
                        ? 'bg-warning/18 text-warning-text'
                        : 'bg-muted text-foreground/75';
            }
        } else if (days < 0) {
            label = t('Late by :count day(s)', { count: -days });
            tone = 'bg-destructive/10 text-destructive';
        } else {
            label = days === 0 ? t('Due today') : t('Due tomorrow');
            tone = 'bg-warning/18 text-warning-text';
        }
    }

    return (
        <span
            className={cn(
                'inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap',
                tone,
            )}
        >
            <CalendarClock className="size-3.5" />
            {label}
        </span>
    );
}

/** The main column: the note, the photos, the steps, the text, the links. */
function Details({
    task,
    creator,
    onOpenPhotos,
}: {
    task: ResearchTask;
    creator: string;
    onOpenPhotos: (images: ResearchFile[], index: number) => void;
}) {
    const { t } = useTranslation();
    const description = task.description?.trim();
    const notes = task.notes?.trim();

    return (
        <>
            {notes && (
                <div className="flex gap-3 rounded-2xl border border-warning/40 bg-warning/12 px-4 py-3.5">
                    <span className="flex size-9 flex-none items-center justify-center rounded-[10px] bg-background text-warning-text">
                        <StickyNote className="size-4.5" />
                    </span>
                    <div className="min-w-0">
                        <p className="text-xs font-bold tracking-wider text-warning-text uppercase">
                            {t('Note from :name', { name: creator })}
                        </p>
                        <p
                            dir="auto"
                            className="mt-0.5 leading-relaxed font-medium whitespace-pre-wrap"
                        >
                            {notes}
                        </p>
                    </div>
                </div>
            )}

            <Gallery
                images={task.images}
                title={task.title}
                onOpen={(index) => onOpenPhotos(task.images, index)}
            />

            {task.items.length > 0 && (
                <Checklist task={task} creator={creator} />
            )}

            {description && (
                <Card
                    icon={<AlignLeft />}
                    title={t('Description')}
                    aside={<CopyButton text={description} label />}
                >
                    <p
                        dir="auto"
                        className="leading-relaxed whitespace-pre-wrap"
                    >
                        {description}
                    </p>
                </Card>
            )}

            {task.links.length > 0 && (
                <Card
                    icon={<Link2 />}
                    title={t('Links')}
                    aside={<Count value={task.links.length} />}
                >
                    <div className="flex flex-col gap-2">
                        {task.links.map((link) => (
                            <LinkRow key={link} link={link} />
                        ))}
                    </div>
                </Card>
            )}

            {!description &&
                task.links.length === 0 &&
                task.items.length === 0 && (
                    <p className="rounded-2xl border border-dashed border-border p-4 text-center text-[13px] text-muted-foreground">
                        {t(
                            ":name didn't add a description, links or a checklist. Ask in the comments if something is missing.",
                            { name: creator },
                        )}
                    </p>
                )}
        </>
    );
}

function Card({
    icon,
    title,
    aside,
    children,
}: {
    icon: ReactNode;
    title: string;
    aside?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="rounded-2xl border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4">
                        {icon}
                    </span>
                    {title}
                </h2>
                {aside}
            </div>
            <div className="p-4">{children}</div>
        </section>
    );
}

function Count({ value }: { value: number | string }) {
    return (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
            {value}
        </span>
    );
}

function Checklist({ task, creator }: { task: ResearchTask; creator: string }) {
    const { t } = useTranslation();
    const done = task.items.filter((item) => item.done).length;
    const total = task.items.length;
    const full = done === total;

    return (
        <Card
            icon={<ListChecks />}
            title={t('Checklist')}
            aside={<Count value={`${done} / ${total}`} />}
        >
            <div
                className={cn(
                    'mb-3 flex items-center gap-2.5 text-[13px] font-semibold text-muted-foreground',
                    full && 'text-success-text',
                )}
            >
                <ProgressBar value={done / total} className="flex-1" />
                <span>
                    {full
                        ? t('All steps done')
                        : t(':done of :total steps done', { done, total })}
                </span>
            </div>
            <div className="flex flex-col gap-2">
                {task.items.map((item) => (
                    <ChecklistRow key={item.id} task={task} item={item} />
                ))}
            </div>
            <p className="mt-2.5 text-xs text-muted-foreground">
                {t("Tap a step when it's done. :name sees it right away.", {
                    name: creator,
                })}
            </p>
        </Card>
    );
}

function ChecklistRow({
    task,
    item,
}: {
    task: ResearchTask;
    item: ResearchItem;
}) {
    const { t, locale } = useTranslation();
    const who = item.done_mine ? t('You') : item.done_by;
    const when = item.done_at
        ? new Date(item.done_at).toLocaleString(dateLocale(locale), {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
          })
        : null;

    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={item.done}
            onClick={() =>
                router.put(
                    toggleItemRoute({ task: task.id, item: item.id }).url,
                    {},
                    { preserveScroll: true, only: ['task'] },
                )
            }
            className={cn(
                'flex min-h-13.5 w-full items-center gap-3 rounded-xl border border-border px-3 py-2 text-left transition-colors outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50',
                item.done ? 'bg-muted/50' : 'bg-card',
            )}
        >
            <span
                className={cn(
                    'flex size-6.5 flex-none items-center justify-center rounded-lg border-2 transition-colors',
                    item.done
                        ? 'border-success bg-success text-white'
                        : 'border-border bg-background text-transparent',
                )}
            >
                <Check className="size-4 stroke-3" />
            </span>
            <span
                dir="auto"
                className={cn(
                    'min-w-0 flex-1 font-medium break-words',
                    item.done &&
                        'text-muted-foreground line-through decoration-muted-foreground/50',
                )}
            >
                {item.body}
            </span>
            {item.done && who && when && (
                <span className="hidden text-xs whitespace-nowrap text-muted-foreground/80 sm:inline">
                    {who} · {when}
                </span>
            )}
        </button>
    );
}

function CopyButton({
    text,
    label = false,
}: {
    text: string;
    label?: boolean;
}) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            toast.success(t('Copied'));
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // No clipboard (insecure page): the text can still be selected.
        }
    };

    const icon = copied ? <Check className="text-success-text" /> : <Copy />;

    return label ? (
        <Button type="button" variant="outline" size="sm" onClick={copy}>
            {icon}
            {copied ? t('Copied') : t('Copy')}
        </Button>
    ) : (
        <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={copy}
            aria-label={t('Copy')}
            title={t('Copy')}
        >
            {icon}
        </Button>
    );
}

/** A link with what it is and where it goes, opened in a new tab or copied. */
function LinkRow({ link }: { link: string }) {
    const { t } = useTranslation();
    const info = linkInfo(link);
    const meta = LINK_KIND[info.kind];

    return (
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card py-2 pr-2 pl-2.5">
            <span
                className={cn(
                    'flex size-9 flex-none items-center justify-center rounded-[10px]',
                    meta.className,
                )}
            >
                <meta.icon className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
                <b className="block truncate text-[13px] font-semibold">
                    {t(meta.label)} · {info.host}
                </b>
                {info.path && (
                    <span className="block truncate text-xs text-muted-foreground">
                        {info.path}
                    </span>
                )}
            </div>
            <CopyButton text={link} />
            <Button asChild variant="secondary" size="sm" className="h-9.5">
                <a href={link} target="_blank" rel="noopener noreferrer">
                    <ExternalLink />
                    {t('Open')}
                </a>
            </Button>
        </div>
    );
}

function DeleteButton({ task }: { task: ResearchTask }) {
    const { t } = useTranslation();

    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button
                    variant="outline"
                    size="icon"
                    className="shrink-0 text-destructive hover:text-destructive"
                    aria-label={t('Delete')}
                >
                    <Trash2 />
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('Delete ":name"?', { name: task.title })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t(
                            'The card, its images and its comments are deleted for good.',
                        )}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        onClick={() => router.delete(destroy(task.id).url)}
                    >
                        {t('Delete')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
