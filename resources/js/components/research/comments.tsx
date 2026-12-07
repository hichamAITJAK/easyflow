import { router } from '@inertiajs/react';
import {
    Check,
    FlaskConical,
    ImagePlus,
    MessageSquare,
    Pencil,
    Play,
    RotateCcw,
    SendHorizontal,
    Trash2,
    X,
} from 'lucide-react';
import {
    Fragment,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
} from 'react';
import type { ClipboardEvent, DragEvent, ReactNode, Ref } from 'react';
import { toast } from 'sonner';
import { ResultFacts } from '@/components/research/status';
import { NOT_FOUND_REASONS, STATUS_META } from '@/components/research/ui';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useInitials } from '@/hooks/use-initials';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import {
    destroy as destroyComment,
    store as storeComment,
    update as updateComment,
} from '@/routes/research/comments';
import type {
    ResearchComment,
    ResearchEvent,
    ResearchFile,
    ResearchTask,
} from '@/types/research';

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_LENGTH = 5000;

/** Text the quick chips put in the box; "…" is selected to be typed over. */
const TEMPLATES = [
    { label: 'Price', text: 'Price: … MAD per unit' },
    { label: 'Min. order', text: 'Minimum order: … pieces' },
    { label: 'Delivery time', text: 'Delivery time: … days' },
    { label: 'Quality', text: 'Quality: ' },
];

type Entry =
    | { kind: 'event'; at: string; event: ResearchEvent }
    | { kind: 'comment'; at: string; comment: ResearchComment };

const dateLocale = (locale: string) => (locale === 'fr' ? 'fr-FR' : 'en-GB');

const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/**
 * A translated sentence with some words in bold: the placeholders are
 * swapped for markers first, then the markers for the nodes.
 */
function Rich({
    text,
    parts,
}: {
    text: string;
    parts: Record<string, ReactNode>;
}) {
    const tokens = text.split(/(\[\[\w+\]\])/);

    return (
        <>
            {tokens.map((token, i) => {
                const key = token.match(/^\[\[(\w+)\]\]$/)?.[1];

                return (
                    <Fragment key={i}>
                        {key && key in parts ? parts[key] : token}
                    </Fragment>
                );
            })}
        </>
    );
}

const mark = (key: string) => `[[${key}]]`;

/**
 * The card's conversation: what happened to it (created, moved, found…)
 * between the comments, by day. Own messages on the right; they can be
 * changed or removed. The super admin can remove any.
 */
export function CommentsPanel({
    task,
    onOpenPhotos,
    className,
}: {
    task: ResearchTask;
    onOpenPhotos: (files: ResearchFile[], index: number) => void;
    className?: string;
}) {
    const { t, locale } = useTranslation();
    const list = useRef<HTMLDivElement>(null);
    const [editing, setEditing] = useState<number | null>(null);
    const [deleting, setDeleting] = useState<ResearchComment | null>(null);
    const [dragging, setDragging] = useState(false);
    const composer = useRef<ComposerHandle | null>(null);

    const entries: Entry[] = [
        ...(task.events ?? []).map((event): Entry => ({
            kind: 'event',
            at: event.at,
            event,
        })),
        ...task.comments.map((comment): Entry => ({
            kind: 'comment',
            at: comment.created_at,
            comment,
        })),
    ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

    const count = task.comments.length;

    // Keep the newest line in view as the thread grows.
    useEffect(() => {
        const el = list.current;

        if (el) {
            el.scrollTop = el.scrollHeight;
        }
    }, [entries.length]);

    const today = startOfDay(new Date());
    const dayLabel = (at: string) => {
        const date = new Date(at);
        const diff = Math.round((today - startOfDay(date)) / 86_400_000);

        return diff === 0
            ? t('Today')
            : diff === 1
              ? t('Yesterday')
              : date.toLocaleDateString(dateLocale(locale), {
                    day: 'numeric',
                    month: 'long',
                });
    };
    const time = (at: string) =>
        new Date(at).toLocaleTimeString(dateLocale(locale), {
            hour: '2-digit',
            minute: '2-digit',
        });

    const onDrop = (e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        composer.current?.addFiles(Array.from(e.dataTransfer.files));
    };

    const lines: ReactNode[] = [];
    let lastDay = '';

    for (const entry of entries) {
        const day = dayLabel(entry.at);

        if (day !== lastDay) {
            lines.push(
                <div
                    key={`day-${entry.at}`}
                    className="mt-1 self-center text-[11px] font-bold tracking-wider text-muted-foreground/70 uppercase"
                >
                    {day}
                </div>,
            );
            lastDay = day;
        }

        lines.push(
            entry.kind === 'event' ? (
                <EventLine
                    key={`e-${entry.event.id}-${entry.at}`}
                    event={entry.event}
                    time={time(entry.at)}
                />
            ) : (
                <Message
                    key={`c-${entry.comment.id}`}
                    task={task}
                    comment={entry.comment}
                    time={time(entry.at)}
                    editing={editing === entry.comment.id}
                    onEdit={() => setEditing(entry.comment.id)}
                    onStopEditing={() => setEditing(null)}
                    onDelete={() => setDeleting(entry.comment)}
                    onOpenPhotos={onOpenPhotos}
                />
            ),
        );
    }

    return (
        <section
            aria-label={t('Comments')}
            onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    setDragging(true);
                }
            }}
            onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragging(false);
                }
            }}
            onDrop={onDrop}
            className={cn(
                'relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card',
                className,
            )}
        >
            <div className="flex flex-none items-center justify-between gap-3 border-b border-border px-4 py-3.5">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <MessageSquare className="size-4" />
                    </span>
                    {t('Comments')}
                </h2>
                {count > 0 && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
                        {count}
                    </span>
                )}
            </div>

            <div
                ref={list}
                aria-live="polite"
                className="flex min-h-0 flex-1 [scrollbar-width:thin] flex-col gap-3 overflow-y-auto px-4 py-3.5"
            >
                {count === 0 && entries.length <= 1 ? (
                    <div className="m-auto flex flex-col items-center gap-2 p-5 text-center text-sm text-muted-foreground">
                        <span className="flex size-13 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                            <MessageSquare className="size-6" />
                        </span>
                        <b className="text-foreground">
                            {t('No comments yet')}
                        </b>
                        <span>
                            {t(
                                'Ask a question, share a price or a photo of the sample.',
                            )}
                        </span>
                    </div>
                ) : (
                    lines
                )}
            </div>

            <Composer task={task} ref={composer} />

            {dragging && (
                <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 font-bold text-primary backdrop-blur-[1px]">
                    {t('Drop photos to add them')}
                </div>
            )}

            <AlertDialog
                open={deleting !== null}
                onOpenChange={(open: boolean) => !open && setDeleting(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('Delete this comment?')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t(
                                'It is removed for everyone. Its photos are deleted too.',
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => {
                                if (!deleting) {
                                    return;
                                }

                                router.delete(
                                    destroyComment({
                                        task: task.id,
                                        comment: deleting.id,
                                    }).url,
                                    {
                                        preserveScroll: true,
                                        only: ['task'],
                                        onSuccess: () =>
                                            toast.success(t('Comment deleted')),
                                    },
                                );
                            }}
                        >
                            {t('Delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}

function EventLine({ event, time }: { event: ResearchEvent; time: string }) {
    const { t } = useTranslation();
    const name = (
        <b className="font-semibold text-foreground/80">
            {event.mine ? t('You') : (event.by?.name ?? t('Deleted user'))}
        </b>
    );

    const Icon =
        event.type === 'found'
            ? Check
            : event.type === 'not_found'
              ? X
              : event.type === 'created'
                ? FlaskConical
                : event.type === 'reopened'
                  ? RotateCcw
                  : Play;

    const sentence =
        event.type === 'created'
            ? t(':name created this research', { name: mark('name') })
            : event.type === 'found'
              ? t(':name marked it as found', { name: mark('name') })
              : event.type === 'not_found'
                ? t(':name marked it as not found', { name: mark('name') })
                : event.type === 'reopened'
                  ? t(':name reopened it', { name: mark('name') })
                  : t(':name moved it to :status', {
                        name: mark('name'),
                        status: mark('status'),
                    });

    const data = event.data ?? {};
    const hasResult =
        event.type === 'found' &&
        (data.price != null ||
            data.supplier ||
            data.delivery_days != null ||
            data.note);

    return (
        <>
            <div className="flex max-w-full items-center gap-1.5 self-center rounded-full bg-muted px-3 py-1.5 text-center text-xs text-muted-foreground">
                <Icon className="size-3.5 flex-none stroke-[2.4]" />
                <span>
                    <Rich
                        text={sentence}
                        parts={{
                            name,
                            status: event.status ? (
                                <b className="font-semibold text-foreground/80">
                                    {t(STATUS_META[event.status].label)}
                                </b>
                            ) : null,
                        }}
                    />{' '}
                    · {time}
                </span>
            </div>

            {hasResult && (
                <div className="w-full rounded-2xl border border-success/30 bg-success/10 px-3 py-2.5 text-[13px]">
                    <p className="flex items-center gap-1.5 font-bold text-success-text">
                        <Check className="size-4 stroke-[2.5]" />
                        {t('Found')}
                    </p>
                    <ResultFacts result={data} compact />
                    {data.note && (
                        <p dir="auto" className="mt-1 whitespace-pre-wrap">
                            {data.note}
                        </p>
                    )}
                </div>
            )}

            {event.type === 'not_found' && data.reason && (
                <div className="w-full rounded-2xl border border-destructive/30 bg-destructive/8 px-3 py-2.5 text-[13px]">
                    <p className="flex items-center gap-1.5 font-bold text-destructive">
                        <X className="size-4 stroke-[2.5]" />
                        {t(NOT_FOUND_REASONS[data.reason])}
                    </p>
                    {data.details && (
                        <p dir="auto" className="mt-1 whitespace-pre-wrap">
                            {data.details}
                        </p>
                    )}
                </div>
            )}
        </>
    );
}

function Message({
    task,
    comment,
    time,
    editing,
    onEdit,
    onStopEditing,
    onDelete,
    onOpenPhotos,
}: {
    task: ResearchTask;
    comment: ResearchComment;
    time: string;
    editing: boolean;
    onEdit: () => void;
    onStopEditing: () => void;
    onDelete: () => void;
    onOpenPhotos: (files: ResearchFile[], index: number) => void;
}) {
    const { t } = useTranslation();
    const getInitials = useInitials();
    const name = comment.author?.name ?? t('Deleted user');
    const admin = comment.author?.role === 'super_admin';
    const mine = comment.mine;
    const files = comment.files;

    return (
        <div
            className={cn(
                'group flex max-w-full items-end gap-2',
                mine && 'flex-row-reverse',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'flex size-7 flex-none items-center justify-center rounded-full text-[11px] font-bold',
                    admin
                        ? 'bg-primary/12 text-primary'
                        : 'bg-warning/20 text-warning-text',
                )}
            >
                {getInitials(name)}
            </span>

            <div
                className={cn(
                    'flex max-w-[calc(100%-5.5rem)] min-w-0 flex-col gap-0.5',
                    mine ? 'items-end' : 'items-start',
                )}
            >
                <div className="px-1 text-xs text-muted-foreground">
                    {!mine && (
                        <>
                            <b className="font-semibold text-foreground/80">
                                {name}
                            </b>{' '}
                            ·{' '}
                        </>
                    )}
                    {time}
                </div>

                {files.length > 0 && (
                    <div
                        className={cn(
                            'my-0.5 grid gap-1',
                            files.length === 1
                                ? 'grid-cols-[180px]'
                                : 'grid-cols-[repeat(2,96px)]',
                        )}
                    >
                        {files.map((file, i) => (
                            <button
                                key={file.id}
                                type="button"
                                onClick={() => onOpenPhotos(files, i)}
                                aria-label={t('Full screen')}
                                className={cn(
                                    'overflow-hidden rounded-[10px] bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                                    files.length === 1
                                        ? 'aspect-[4/5]'
                                        : 'aspect-square',
                                )}
                            >
                                <img
                                    src={file.url}
                                    alt={file.name}
                                    loading="lazy"
                                    className="size-full object-cover"
                                />
                            </button>
                        ))}
                    </div>
                )}

                {editing ? (
                    <EditBox
                        task={task}
                        comment={comment}
                        onDone={onStopEditing}
                    />
                ) : (
                    comment.body && (
                        <div
                            dir="auto"
                            className={cn(
                                'border px-3 py-2 text-sm leading-normal break-words whitespace-pre-wrap',
                                mine
                                    ? 'rounded-[16px_16px_6px_16px] border-primary/20 bg-primary/10'
                                    : 'rounded-[16px_16px_16px_6px] border-border bg-muted/60',
                            )}
                        >
                            {comment.body}
                            {comment.edited && (
                                <span className="ml-1.5 text-[11px] text-muted-foreground/70">
                                    · {t('edited')}
                                </span>
                            )}
                        </div>
                    )
                )}
            </div>

            {!editing && (comment.can_edit || comment.can_delete) && (
                <div className="flex gap-0.5 transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                    {comment.can_edit && comment.body && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground"
                            onClick={onEdit}
                            aria-label={t('Edit')}
                            title={t('Edit')}
                        >
                            <Pencil />
                        </Button>
                    )}
                    {comment.can_delete && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={onDelete}
                            aria-label={t('Delete')}
                            title={t('Delete')}
                        >
                            <Trash2 />
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}

function EditBox({
    task,
    comment,
    onDone,
}: {
    task: ResearchTask;
    comment: ResearchComment;
    onDone: () => void;
}) {
    const { t } = useTranslation();
    const [body, setBody] = useState(comment.body ?? '');
    const [saving, setSaving] = useState(false);
    const empty = !body.trim() && comment.files.length === 0;

    const save = () => {
        if (empty || saving) {
            return;
        }

        if (body.trim() === (comment.body ?? '').trim()) {
            onDone();

            return;
        }

        router.put(
            updateComment({ task: task.id, comment: comment.id }).url,
            { body: body.trim() },
            {
                preserveScroll: true,
                only: ['task'],
                onStart: () => setSaving(true),
                onFinish: () => setSaving(false),
                onSuccess: () => {
                    onDone();
                    toast.success(t('Comment saved'));
                },
            },
        );
    };

    return (
        <div className="flex w-72 max-w-full flex-col gap-2">
            <Textarea
                autoFocus
                dir="auto"
                rows={3}
                maxLength={MAX_LENGTH}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onFocus={(e) =>
                    e.currentTarget.setSelectionRange(
                        e.currentTarget.value.length,
                        e.currentTarget.value.length,
                    )
                }
                onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        onDone();
                    }

                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        save();
                    }
                }}
                className="max-h-40"
            />
            <div className="flex justify-end gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onDone}
                >
                    {t('Cancel')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    disabled={empty || saving}
                    onClick={save}
                >
                    {saving && <Spinner />}
                    {t('Save')}
                </Button>
            </div>
        </div>
    );
}

type ComposerHandle = { addFiles: (files: File[]) => void };
type Photo = { key: string; file: File; url: string };

/** Writing a comment: text, quick chips, up to 4 photos. */
function Composer({
    task,
    ref,
}: {
    task: ResearchTask;
    ref: Ref<ComposerHandle>;
}) {
    const { t } = useTranslation();
    const box = useRef<HTMLTextAreaElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const [body, setBody] = useState('');
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const sending = progress !== null;
    const canSend = (body.trim() !== '' || photos.length > 0) && !sending;

    // Previews' memory is freed when the page goes.
    const previews = useRef<string[]>([]);
    useEffect(() => {
        const urls = previews.current;

        return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, []);

    const addFiles = (files: File[]) => {
        let problem: string | null = null;
        const added: Photo[] = [];

        for (const file of files) {
            if (photos.length + added.length >= MAX_PHOTOS) {
                problem = t('4 photos per comment at most.');
                break;
            }

            if (!file.type.startsWith('image/')) {
                problem = t(':file is not a photo.', { file: file.name });
                continue;
            }

            if (file.size > MAX_PHOTO_BYTES) {
                problem = t(':file is too large. Max 8 MB.', {
                    file: file.name,
                });
                continue;
            }

            const url = URL.createObjectURL(file);
            previews.current.push(url);
            added.push({ key: url, file, url });
        }

        setError(problem);
        setPhotos((current) => [...current, ...added]);
        box.current?.focus();
    };

    useImperativeHandle(ref, () => ({ addFiles }));

    const onPaste = (e: ClipboardEvent) => {
        const files = Array.from(e.clipboardData.files).filter((file) =>
            file.type.startsWith('image/'),
        );

        if (files.length > 0) {
            e.preventDefault();
            addFiles(files);
        }
    };

    const insert = (template: string) => {
        const text = t(template);
        const next =
            (body.trim() ? body.replace(/\s*$/, '') + '\n' : '') + text;
        setBody(next);

        requestAnimationFrame(() => {
            const el = box.current;

            if (!el) {
                return;
            }

            el.focus();
            const at = next.lastIndexOf('…');

            if (at >= next.length - text.length) {
                el.setSelectionRange(at, at + 1);
            } else {
                el.setSelectionRange(next.length, next.length);
            }
        });
    };

    const send = () => {
        if (!canSend) {
            return;
        }

        router.post(
            storeComment(task.id).url,
            { body: body.trim(), images: photos.map((photo) => photo.file) },
            {
                forceFormData: true,
                preserveScroll: true,
                only: ['task'],
                onStart: () => setProgress(0),
                onProgress: (event) =>
                    setProgress(event?.percentage ? event.percentage / 100 : 0),
                onFinish: () => setProgress(null),
                onError: (errors) =>
                    setError(
                        (Object.values(errors)[0] as string | undefined) ??
                            null,
                    ),
                onSuccess: () => {
                    setBody('');
                    setPhotos([]);
                    setError(null);
                    toast.success(t('Comment sent'));
                },
            },
        );
    };

    return (
        <div className="flex-none border-t border-border bg-card px-3 pt-2.5 pb-3">
            <div
                aria-label={t('Quick text')}
                className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto pb-2"
            >
                {TEMPLATES.map((template) => (
                    <button
                        key={template.label}
                        type="button"
                        onClick={() => insert(template.text)}
                        className="h-7.5 flex-none rounded-full border border-border px-2.5 text-xs font-semibold text-muted-foreground transition-colors outline-none hover:border-primary/40 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        {t(template.label)}
                    </button>
                ))}
            </div>

            {error && (
                <p
                    role="alert"
                    className="mb-1.5 text-xs font-semibold text-destructive"
                >
                    {error}
                </p>
            )}

            {photos.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                    {photos.map((photo) => (
                        <div
                            key={photo.key}
                            className="relative size-14.5 overflow-hidden rounded-[10px] border border-border bg-muted"
                        >
                            <img
                                src={photo.url}
                                alt={photo.file.name}
                                className={cn(
                                    'size-full object-cover',
                                    sending && 'opacity-55',
                                )}
                            />
                            {!sending && (
                                <button
                                    type="button"
                                    onClick={() =>
                                        setPhotos((current) =>
                                            current.filter(
                                                (p) => p.key !== photo.key,
                                            ),
                                        )
                                    }
                                    aria-label={t('Remove image')}
                                    className="absolute top-0.5 right-0.5 flex size-5.5 items-center justify-center rounded-full bg-black/65 text-white"
                                >
                                    <X className="size-3 stroke-[2.5]" />
                                </button>
                            )}
                            {sending && (
                                <div className="absolute inset-x-0 bottom-0 h-1.25 bg-black/30">
                                    <div
                                        className="h-full bg-primary transition-[width]"
                                        style={{
                                            width: `${Math.round((progress ?? 0) * 100)}%`,
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            <label htmlFor="comment-body" className="sr-only">
                {t('Write a comment…')}
            </label>
            <Textarea
                ref={box}
                id="comment-body"
                dir="auto"
                rows={1}
                maxLength={MAX_LENGTH}
                value={body}
                placeholder={t('Write a comment…')}
                onChange={(e) => setBody(e.target.value)}
                onPaste={onPaste}
                onKeyDown={(e) => {
                    const touch =
                        typeof window !== 'undefined' &&
                        window.matchMedia('(pointer: coarse)').matches;

                    if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing &&
                        !touch
                    ) {
                        e.preventDefault();
                        send();
                    }
                }}
                className="max-h-40 min-h-12 resize-none"
            />

            <div className="mt-2 flex items-center gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9.5"
                    disabled={photos.length >= MAX_PHOTOS || sending}
                    onClick={() => fileInput.current?.click()}
                >
                    <ImagePlus />
                    {t('Photo')}
                </Button>
                <input
                    ref={fileInput}
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    onChange={(e) => {
                        addFiles(Array.from(e.target.files ?? []));
                        e.target.value = '';
                    }}
                />
                <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground pointer-fine:inline">
                    {t('Enter to send · Shift + Enter for a new line')}
                </span>
                <span className="flex-1 pointer-fine:hidden" />
                <Button
                    type="button"
                    size="sm"
                    className="h-9.5 px-3"
                    disabled={!canSend}
                    onClick={send}
                >
                    {sending ? <Spinner /> : <SendHorizontal />}
                    {t('Send')}
                </Button>
            </div>
        </div>
    );
}
