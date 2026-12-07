import { router } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    Check,
    Circle,
    ExternalLink,
    FlaskConical,
    PackageOpen,
    PackageSearch,
    Pencil,
    Plus,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, ReactNode } from 'react';
import { ResearchCardView } from '@/components/research/card';
import {
    DueLabel,
    KIND_LABEL,
    LINK_KIND,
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
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useInitials } from '@/hooks/use-initials';
import { useTranslation } from '@/hooks/use-translation';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { destroy, store, update } from '@/routes/super-admin/research';
import type {
    ResearchKind,
    ResearchManager,
    ResearchTask,
} from '@/types/research';

/** The server's limits (SaveResearchTaskRequest), checked here first. */
const LIMITS = {
    title: 160,
    description: 5000,
    notes: 5000,
    images: 10,
    imageBytes: 8 * 1024 * 1024,
    links: 20,
    steps: 50,
    step: 255,
};
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

type Photo = {
    key: string;
    /** Saved already; a new one carries its file instead. */
    id?: number;
    file?: File;
    url: string;
    name: string;
};
type Step = { key: string; id?: number; body: string; done: boolean };
type Problem = 'title' | 'assignee' | 'description' | 'notes';

let keySeed = 0;
const nextKey = () => `k${++keySeed}`;

/** A calendar day from today, as the date picker writes it. */
function dayFromToday(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "aliexpress.com/item/1" → "https://aliexpress.com/item/1"; null if no address. */
function normalizeUrl(value: string): string | null {
    let text = value.trim();

    if (!text || /\s/.test(text)) {
        return null;
    }

    if (!/^https?:\/\//i.test(text)) {
        text = `https://${text}`;
    }

    try {
        const url = new URL(text);

        return url.hostname.includes('.') ? url.href : null;
    } catch {
        return null;
    }
}

/**
 * The super admin's form for a research card, new or edited: what to
 * find, for whom and by when, then photos, links, a checklist and notes,
 * with the card as it will look on the board beside it.
 */
export function TaskFormDialog({
    open,
    onOpenChange,
    managers,
    task,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    managers: ResearchManager[];
    /** The card being edited; none for a new one. */
    task?: ResearchTask;
}) {
    // Mounted on each opening, so the form starts from the card.
    return open ? (
        <TaskForm
            managers={managers}
            task={task}
            onClose={() => onOpenChange(false)}
        />
    ) : null;
}

function TaskForm({
    managers,
    task,
    onClose,
}: {
    managers: ResearchManager[];
    task?: ResearchTask;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const fileInput = useRef<HTMLInputElement>(null);
    const linkInput = useRef<HTMLInputElement>(null);
    const stepInput = useRef<HTMLInputElement>(null);

    const [title, setTitle] = useState(task?.title ?? '');
    const [kind, setKind] = useState<ResearchKind>(task?.kind ?? 'test');
    const [assigneeId, setAssigneeId] = useState(
        task?.assignee
            ? String(task.assignee.id)
            : managers.length === 1
              ? String(managers[0].id)
              : '',
    );
    const [dueOn, setDueOn] = useState(task?.due_on ?? '');
    const [description, setDescription] = useState(task?.description ?? '');
    const [notes, setNotes] = useState(task?.notes ?? '');
    const [photos, setPhotos] = useState<Photo[]>(() =>
        (task?.images ?? []).map((image) => ({
            key: nextKey(),
            id: image.id,
            url: image.url,
            name: image.name,
        })),
    );
    const [imageErrors, setImageErrors] = useState<string[]>([]);
    const [dragging, setDragging] = useState(false);
    const [links, setLinks] = useState<string[]>(task?.links ?? []);
    const [linkDraft, setLinkDraft] = useState('');
    const [linkError, setLinkError] = useState<string | null>(null);
    const [steps, setSteps] = useState<Step[]>(() =>
        (task?.items ?? []).map((item) => ({
            key: nextKey(),
            id: item.id,
            body: item.body,
            done: item.done,
        })),
    );
    const [stepDraft, setStepDraft] = useState('');

    const [tried, setTried] = useState(false);
    const [serverErrors, setServerErrors] = useState<Record<string, string>>(
        {},
    );
    const [processing, setProcessing] = useState(false);
    const [progress, setProgress] = useState<number | null>(null);
    const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);

    // Previews' memory is freed when the form closes.
    const previews = useRef<string[]>([]);
    useEffect(() => {
        const urls = previews.current;

        return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, []);

    const snapshot = () =>
        JSON.stringify([
            title,
            kind,
            assigneeId,
            dueOn,
            description,
            notes,
            photos.map((photo) => photo.key),
            links,
            steps.map((step) => step.body),
            stepDraft,
            linkDraft,
        ]);
    const [initial] = useState(snapshot);

    const manager = managers.find((m) => String(m.id) === assigneeId);
    const removedPhotos = (task?.images ?? []).filter(
        (image) => !photos.some((photo) => photo.id === image.id),
    );

    const problems: Partial<Record<Problem, string>> = {};

    if (!title.trim()) {
        problems.title = t('Write the product name');
    } else if (title.length > LIMITS.title) {
        problems.title = t('Too long: :count / :max characters', {
            count: title.length,
            max: LIMITS.title,
        });
    }

    if (!manager) {
        problems.assignee = t('Choose who will look for it');
    }

    if (description.length > LIMITS.description) {
        problems.description = t('Too long: :count / :max characters', {
            count: description.length,
            max: LIMITS.description,
        });
    }

    if (notes.length > LIMITS.notes) {
        problems.notes = t('Too long: :count / :max characters', {
            count: notes.length,
            max: LIMITS.notes,
        });
    }

    const firstServer = (prefix: string) =>
        Object.entries(serverErrors).find(
            ([key]) => key === prefix || key.startsWith(`${prefix}.`),
        )?.[1];
    const errorOf = (field: Problem, serverKey: string) =>
        (tried ? problems[field] : undefined) ?? firstServer(serverKey);

    const requestClose = () => {
        if (processing) {
            return;
        }

        if (snapshot() !== initial) {
            setConfirm('discard');
        } else {
            onClose();
        }
    };

    /* ---------- photos ---------- */

    const addPhotos = (files: File[]) => {
        const errors: string[] = [];
        const next = [...photos];

        for (const file of files) {
            if (!IMAGE_TYPES.includes(file.type)) {
                errors.push(
                    t(':file is not a photo (JPG, PNG, WebP or GIF).', {
                        file: file.name,
                    }),
                );
            } else if (file.size > LIMITS.imageBytes) {
                errors.push(
                    t(':file is too large (:size MB). Max 8 MB.', {
                        file: file.name,
                        size: (file.size / 1048576).toFixed(1),
                    }),
                );
            } else if (next.length >= LIMITS.images) {
                const max = t('You can add 10 photos at most.');

                if (!errors.includes(max)) {
                    errors.push(max);
                }
            } else {
                const url = URL.createObjectURL(file);
                previews.current.push(url);
                next.push({ key: nextKey(), file, url, name: file.name });
            }
        }

        setPhotos(next);
        setImageErrors(errors);
    };

    const makeCover = (key: string) =>
        setPhotos((current) => {
            const photo = current.find((p) => p.key === key);

            return photo
                ? [photo, ...current.filter((p) => p.key !== key)]
                : current;
        });

    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        addPhotos(Array.from(event.dataTransfer.files));
    };

    // A photo pasted anywhere in the form joins the photos.
    const onPaste = (event: ClipboardEvent) => {
        const files = Array.from(event.clipboardData.files).filter((file) =>
            file.type.startsWith('image/'),
        );

        if (files.length > 0) {
            event.preventDefault();
            addPhotos(files);
        }
    };

    /* ---------- links ---------- */

    /** Adds every address in the text; returns the list and any problem. */
    const withLinks = (
        text: string,
    ): { list: string[]; error: string | null } => {
        const list = [...links];
        let error: string | null = null;

        for (const part of text.split(/\s+/).filter(Boolean)) {
            if (list.length >= LIMITS.links) {
                error = t('You can add 20 links at most.');
                break;
            }

            const url = normalizeUrl(part);

            if (!url) {
                error = t('This is not a valid web address.');
            } else if (list.includes(url)) {
                error = t('This link is already in the list.');
            } else {
                list.push(url);
            }
        }

        return { list, error };
    };

    const addLinks = (text: string) => {
        const { list, error } = withLinks(text);
        setLinks(list);
        setLinkError(error);

        if (!error) {
            setLinkDraft('');
        }

        return { list, error };
    };

    /* ---------- checklist ---------- */

    const withSteps = (text: string): Step[] => {
        const next = [...steps];

        for (const line of text.split(/\n+/).map((l) => l.trim())) {
            if (line && next.length < LIMITS.steps) {
                next.push({
                    key: nextKey(),
                    body: line.slice(0, LIMITS.step),
                    done: false,
                });
            }
        }

        return next;
    };

    const addSteps = (text: string) => {
        const next = withSteps(text);
        setSteps(next);
        setStepDraft('');

        return next;
    };

    const moveStep = (key: string, by: -1 | 1) =>
        setSteps((current) => {
            const from = current.findIndex((s) => s.key === key);
            const to = from + by;

            if (from < 0 || to < 0 || to >= current.length) {
                return current;
            }

            const next = [...current];
            [next[from], next[to]] = [next[to], next[from]];

            return next;
        });

    /* ---------- send ---------- */

    const focusField = (id: string) => {
        const element = document.getElementById(id);
        element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        element?.focus({ preventScroll: true });
    };

    const submit = () => {
        // What is still typed in the two "add" boxes counts.
        const finalSteps = stepDraft.trim() ? addSteps(stepDraft) : steps;
        let finalLinks = links;

        if (linkDraft.trim()) {
            const { list, error } = addLinks(linkDraft);

            if (error) {
                linkInput.current?.focus();

                return;
            }

            finalLinks = list;
        }

        setTried(true);
        setServerErrors({});

        const order: [Problem, string][] = [
            ['title', 'rs-title'],
            ['assignee', 'rs-assignee'],
            ['description', 'rs-description'],
            ['notes', 'rs-notes'],
        ];
        const first = order.find(([field]) => problems[field]);

        if (first) {
            focusField(first[1]);

            return;
        }

        const added = photos.filter((photo) => photo.file);
        const data = {
            title: title.trim(),
            kind,
            assignee_id: assigneeId,
            due_on: dueOn,
            description: description.trim(),
            notes: notes.trim(),
            links: finalLinks,
            items: finalSteps
                .filter((step) => step.body.trim())
                .map((step) => ({ id: step.id ?? '', body: step.body.trim() })),
            images: added.map((photo) => photo.file as File),
            image_order: photos.map((photo) =>
                photo.file ? `n:${added.indexOf(photo)}` : `e:${photo.id}`,
            ),
            remove_image_ids: removedPhotos.map((image) => image.id),
        };

        const options = {
            preserveScroll: true,
            forceFormData: true,
            onStart: () => setProcessing(true),
            onProgress: (event?: { percentage?: number }) =>
                setProgress(event?.percentage ?? null),
            onFinish: () => {
                setProcessing(false);
                setProgress(null);
            },
            onError: (errors: Record<string, string>) =>
                setServerErrors(errors),
            onSuccess: onClose,
        };

        if (task) {
            router.put(update(task.id).url, data, options);
        } else {
            router.post(store().url, data, options);
        }
    };

    /* ---------- footer text ---------- */

    const problemNames: Record<Problem, string> = {
        title: t('product name'),
        assignee: t('fulfilment manager'),
        description: t('description'),
        notes: t('notes'),
    };
    const problemKeys = Object.keys(problems) as Problem[];
    const firstName = manager?.name.split(' ')[0];
    const newPhotos = photos.filter((photo) => photo.file).length;

    const primaryLabel = processing
        ? newPhotos > 0 && progress !== null && progress < 100
            ? t('Uploading photos… :percent%', { percent: progress })
            : t('Saving…')
        : task
          ? t('Save changes')
          : firstName
            ? t('Send to :name', { name: firstName })
            : t('Send research');

    const preview = {
        title,
        kind,
        status: task?.status ?? ('todo' as const),
        due_on: dueOn || null,
        notes,
        cover: photos[0]?.url ?? null,
        assignee: manager?.name ?? null,
        items_count: steps.filter((s) => s.body.trim()).length,
        items_done_count: steps.filter((s) => s.done && s.body.trim()).length,
        images_count: photos.length,
        links_count: links.length,
    };

    return (
        <>
            <Dialog
                open
                onOpenChange={(next: boolean) => !next && requestClose()}
            >
                <DialogContent
                    showCloseButton={false}
                    onPaste={onPaste}
                    className="flex h-dvh max-h-none w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(92vh,900px)] sm:max-w-[min(1080px,calc(100%-2rem))] sm:rounded-xl"
                >
                    <header className="flex flex-none items-center gap-3 border-b border-border px-5 py-4">
                        <span className="flex size-10 flex-none items-center justify-center rounded-lg bg-primary/10 text-primary">
                            {task ? (
                                <Pencil className="size-5" />
                            ) : (
                                <PackageSearch className="size-5" />
                            )}
                        </span>
                        <div className="min-w-0 flex-1">
                            <DialogTitle className="text-lg font-semibold">
                                {task
                                    ? t('Edit research card')
                                    : t('New product research')}
                            </DialogTitle>
                            <DialogDescription className="truncate text-sm text-muted-foreground">
                                {task
                                    ? t('Created by :name · :date', {
                                          name: task.creator?.name ?? '—',
                                          date: formatDate(task.created_at),
                                      })
                                    : t(
                                          'Send a product to find to a fulfilment manager',
                                      )}
                            </DialogDescription>
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={requestClose}
                            disabled={processing}
                            aria-label={t('Close')}
                        >
                            <X />
                        </Button>
                    </header>

                    <div className="flex min-h-0 flex-1">
                        <div className="min-w-0 flex-1 space-y-5 overflow-y-auto bg-muted/30 p-3 sm:p-5">
                            {/* 1 */}
                            <Section n={1} title={t('What to find')}>
                                <Field
                                    id="rs-title"
                                    label={t('Product name')}
                                    required
                                    counter={
                                        <Counter
                                            length={title.length}
                                            max={LIMITS.title}
                                        />
                                    }
                                    error={errorOf('title', 'title')}
                                >
                                    <Input
                                        id="rs-title"
                                        dir="auto"
                                        value={title}
                                        onChange={(e) =>
                                            setTitle(e.target.value)
                                        }
                                        placeholder={t(
                                            'e.g. Portable USB mini blender 380 ml',
                                        )}
                                        aria-invalid={
                                            !!errorOf('title', 'title')
                                        }
                                        autoFocus={!task}
                                    />
                                </Field>

                                <div className="space-y-2">
                                    <p className="text-sm font-medium">
                                        {t('This product is for')}{' '}
                                        <span className="text-destructive">
                                            *
                                        </span>
                                    </p>
                                    <RadioGroup
                                        value={kind}
                                        onValueChange={(value: string) =>
                                            setKind(value as ResearchKind)
                                        }
                                        className="grid gap-2.5 sm:grid-cols-2"
                                        aria-label={t('This product is for')}
                                    >
                                        {(['test', 'sample'] as const).map(
                                            (value) => {
                                                const Icon =
                                                    value === 'test'
                                                        ? FlaskConical
                                                        : PackageOpen;

                                                return (
                                                    <ChoiceCard
                                                        key={value}
                                                        id={`rs-kind-${value}`}
                                                        value={value}
                                                        media={
                                                            <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-background text-primary">
                                                                <Icon className="size-[18px]" />
                                                            </span>
                                                        }
                                                        title={t(
                                                            KIND_LABEL[value],
                                                        )}
                                                        hint={
                                                            value === 'test'
                                                                ? t(
                                                                      'To test it before selling',
                                                                  )
                                                                : t(
                                                                      'Échantillon, to check the quality',
                                                                  )
                                                        }
                                                    />
                                                );
                                            },
                                        )}
                                    </RadioGroup>
                                </div>
                            </Section>

                            {/* 2 */}
                            <Section n={2} title={t('Who and when')}>
                                <div className="space-y-2">
                                    <p className="text-sm font-medium">
                                        {t('Fulfilment manager')}{' '}
                                        <span className="text-destructive">
                                            *
                                        </span>
                                    </p>
                                    {managers.length === 0 ? (
                                        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                                            {t(
                                                'Add a fulfilment manager first, from Team > Fulfilment managers.',
                                            )}
                                        </p>
                                    ) : (
                                        <RadioGroup
                                            id="rs-assignee"
                                            tabIndex={-1}
                                            value={assigneeId}
                                            onValueChange={setAssigneeId}
                                            className="grid gap-2.5 sm:grid-cols-2"
                                            aria-label={t('Fulfilment manager')}
                                            aria-invalid={
                                                !!errorOf(
                                                    'assignee',
                                                    'assignee_id',
                                                )
                                            }
                                        >
                                            {managers.map((m) => (
                                                <ManagerCard
                                                    key={m.id}
                                                    manager={m}
                                                    invalid={
                                                        !!errorOf(
                                                            'assignee',
                                                            'assignee_id',
                                                        )
                                                    }
                                                />
                                            ))}
                                        </RadioGroup>
                                    )}
                                    {managers.length === 1 && (
                                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <Check className="size-3.5" />
                                            {t(
                                                'Filled in by itself: there is only one fulfilment manager.',
                                            )}
                                        </p>
                                    )}
                                    <FieldError
                                        message={errorOf(
                                            'assignee',
                                            'assignee_id',
                                        )}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <Label htmlFor="rs-due">
                                        {t('Due date')}{' '}
                                        <span className="font-normal text-muted-foreground">
                                            ({t('optional')})
                                        </span>
                                    </Label>
                                    <div className="flex flex-wrap items-center gap-3">
                                        <DatePicker
                                            id="rs-due"
                                            value={dueOn || undefined}
                                            onChange={(value) =>
                                                setDueOn(value ?? '')
                                            }
                                            placeholder={t('No due date')}
                                            className="w-full sm:w-56"
                                        />
                                        <DueLabel date={dueOn || null} />
                                    </div>
                                    <div
                                        className="flex flex-wrap gap-1.5"
                                        role="group"
                                        aria-label={t('Due date')}
                                    >
                                        {(
                                            [
                                                ['Today', 0],
                                                ['Tomorrow', 1],
                                                ['In 3 days', 3],
                                                ['Next week', 7],
                                            ] as const
                                        ).map(([label, days]) => {
                                            const value = dayFromToday(days);

                                            return (
                                                <Button
                                                    key={label}
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    aria-pressed={
                                                        dueOn === value
                                                    }
                                                    onClick={() =>
                                                        setDueOn(value)
                                                    }
                                                    className="h-8 rounded-full aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                                                >
                                                    {t(label)}
                                                </Button>
                                            );
                                        })}
                                        {dueOn && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => setDueOn('')}
                                                className="h-8 rounded-full text-muted-foreground"
                                            >
                                                <X />
                                                {t('Clear')}
                                            </Button>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {t(
                                            'The card shows late, due today or due tomorrow.',
                                        )}
                                    </p>
                                    <FieldError
                                        message={firstServer('due_on')}
                                    />
                                </div>
                            </Section>

                            {/* 3 */}
                            <Section
                                n={3}
                                title={t('Description')}
                                aside={t('optional')}
                            >
                                <Field
                                    id="rs-description"
                                    label={t('Description')}
                                    hideLabel
                                    counter={
                                        <Counter
                                            length={description.length}
                                            max={LIMITS.description}
                                        />
                                    }
                                    error={errorOf(
                                        'description',
                                        'description',
                                    )}
                                >
                                    <Textarea
                                        id="rs-description"
                                        dir="auto"
                                        rows={5}
                                        value={description}
                                        onChange={(e) =>
                                            setDescription(e.target.value)
                                        }
                                        placeholder={t(
                                            'What it is, colours, sizes, quantity, target price…',
                                        )}
                                        aria-invalid={
                                            !!errorOf(
                                                'description',
                                                'description',
                                            )
                                        }
                                    />
                                </Field>
                            </Section>

                            {/* 4 */}
                            <Section
                                n={4}
                                title={t('Photos')}
                                aside={`${photos.length} / ${LIMITS.images}`}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setDragging(true);
                                }}
                                onDragLeave={(e) => {
                                    if (
                                        !e.currentTarget.contains(
                                            e.relatedTarget as Node | null,
                                        )
                                    ) {
                                        setDragging(false);
                                    }
                                }}
                                onDrop={onDrop}
                            >
                                {photos.length < LIMITS.images && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fileInput.current?.click()
                                        }
                                        disabled={processing}
                                        className={cn(
                                            'flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-primary/30 bg-background px-4 py-5 text-center text-primary transition-colors outline-none hover:border-primary/60 hover:bg-primary/5 focus-visible:ring-3 focus-visible:ring-ring/50',
                                            dragging &&
                                                'border-primary bg-primary/10',
                                        )}
                                    >
                                        <Upload className="size-6" />
                                        <span className="text-sm font-semibold">
                                            {t('Choose photos')}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {t(
                                                'or drop / paste them here · JPG, PNG, WebP or GIF · 8 MB each · up to 10',
                                            )}
                                        </span>
                                    </button>
                                )}
                                <input
                                    ref={fileInput}
                                    type="file"
                                    accept={IMAGE_TYPES.join(',')}
                                    multiple
                                    hidden
                                    onChange={(e) => {
                                        addPhotos(
                                            Array.from(e.target.files ?? []),
                                        );
                                        e.target.value = '';
                                    }}
                                />

                                {photos.length > 0 && (
                                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(104px,1fr))]">
                                        {photos.map((photo, index) => (
                                            <div
                                                key={photo.key}
                                                className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted"
                                            >
                                                <img
                                                    src={photo.url}
                                                    alt={photo.name}
                                                    className="size-full object-cover"
                                                />
                                                {!processing && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setPhotos(
                                                                (current) =>
                                                                    current.filter(
                                                                        (p) =>
                                                                            p.key !==
                                                                            photo.key,
                                                                    ),
                                                            )
                                                        }
                                                        className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full bg-black/65 text-white outline-none hover:bg-black/80 focus-visible:ring-3 focus-visible:ring-ring/50"
                                                        aria-label={`${t('Remove photo')} ${photo.name}`}
                                                    >
                                                        <X className="size-3.5" />
                                                    </button>
                                                )}
                                                {index === 0 ? (
                                                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                                        {t('Cover')}
                                                    </span>
                                                ) : (
                                                    !processing && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                makeCover(
                                                                    photo.key,
                                                                )
                                                            }
                                                            className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white outline-none hover:bg-black/80 focus-visible:ring-3 focus-visible:ring-ring/50"
                                                        >
                                                            {t('Make cover')}
                                                        </button>
                                                    )
                                                )}
                                                {processing &&
                                                    photo.file &&
                                                    progress !== null && (
                                                        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/25">
                                                            <div
                                                                className="h-full bg-primary transition-[width]"
                                                                style={{
                                                                    width: `${progress}%`,
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {[
                                    ...imageErrors,
                                    ...(firstServer('images')
                                        ? [firstServer('images') as string]
                                        : []),
                                ].length > 0 && (
                                    <div className="space-y-1.5" role="alert">
                                        {imageErrors.map((error, index) => (
                                            <div
                                                key={error}
                                                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive"
                                            >
                                                <AlertCircle className="size-3.5 shrink-0" />
                                                <span className="flex-1">
                                                    {error}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setImageErrors(
                                                            (current) =>
                                                                current.filter(
                                                                    (_, i) =>
                                                                        i !==
                                                                        index,
                                                                ),
                                                        )
                                                    }
                                                    aria-label={t('Close')}
                                                >
                                                    <X className="size-3.5" />
                                                </button>
                                            </div>
                                        ))}
                                        <FieldError
                                            message={firstServer('images')}
                                        />
                                    </div>
                                )}

                                {task && removedPhotos.length > 0 && (
                                    <p className="text-xs text-muted-foreground">
                                        {t(
                                            'Removed photos are deleted from the disk when you save.',
                                        )}
                                    </p>
                                )}
                            </Section>

                            {/* 5 */}
                            <Section
                                n={5}
                                title={t('Links')}
                                aside={`${links.length} / ${LIMITS.links}`}
                            >
                                <div className="flex gap-2">
                                    <Label
                                        htmlFor="rs-link"
                                        className="sr-only"
                                    >
                                        {t('Links')}
                                    </Label>
                                    <Input
                                        id="rs-link"
                                        ref={linkInput}
                                        inputMode="url"
                                        autoComplete="off"
                                        value={linkDraft}
                                        onChange={(e) => {
                                            setLinkDraft(e.target.value);
                                            setLinkError(null);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                addLinks(linkDraft);
                                            }
                                        }}
                                        onPaste={(e) => {
                                            const text =
                                                e.clipboardData.getData('text');

                                            if (/\s/.test(text.trim())) {
                                                e.preventDefault();
                                                addLinks(text);
                                            }
                                        }}
                                        placeholder={t(
                                            'Paste a link: AliExpress, a competitor’s store, a video…',
                                        )}
                                        aria-invalid={!!linkError}
                                        disabled={links.length >= LIMITS.links}
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => addLinks(linkDraft)}
                                        disabled={
                                            !linkDraft.trim() ||
                                            links.length >= LIMITS.links
                                        }
                                    >
                                        <Plus />
                                        {t('Add')}
                                    </Button>
                                </div>
                                <FieldError
                                    message={linkError ?? firstServer('links')}
                                />
                                {links.length > 0 && (
                                    <ul className="space-y-2">
                                        {links.map((link) => {
                                            const info = linkInfo(link);
                                            const meta = LINK_KIND[info.kind];

                                            return (
                                                <li
                                                    key={link}
                                                    className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2"
                                                >
                                                    <span
                                                        className={cn(
                                                            'flex size-8 flex-none items-center justify-center rounded-md',
                                                            meta.className,
                                                        )}
                                                    >
                                                        <meta.icon className="size-4" />
                                                    </span>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block truncate text-sm font-semibold">
                                                            {info.host}
                                                        </span>
                                                        <span className="block truncate text-xs text-muted-foreground">
                                                            {link}
                                                        </span>
                                                    </span>
                                                    <span
                                                        className={cn(
                                                            'hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline',
                                                            meta.className,
                                                        )}
                                                    >
                                                        {t(meta.label)}
                                                    </span>
                                                    <Button
                                                        asChild
                                                        variant="ghost"
                                                        size="icon"
                                                    >
                                                        <a
                                                            href={link}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            aria-label={`${t('Open')} ${info.host}`}
                                                        >
                                                            <ExternalLink />
                                                        </a>
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => {
                                                            setLinks(
                                                                (current) =>
                                                                    current.filter(
                                                                        (l) =>
                                                                            l !==
                                                                            link,
                                                                    ),
                                                            );
                                                            setLinkError(null);
                                                        }}
                                                        aria-label={`${t('Remove')} ${info.host}`}
                                                    >
                                                        <X />
                                                    </Button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </Section>

                            {/* 6 */}
                            <Section
                                n={6}
                                title={t('Checklist')}
                                aside={`${steps.length} / ${LIMITS.steps}`}
                            >
                                {task && steps.some((step) => step.done) && (
                                    <p className="-mt-1 text-xs text-muted-foreground">
                                        {t(
                                            'Ticked steps you keep stay ticked. Removed steps are deleted.',
                                        )}
                                    </p>
                                )}
                                {steps.length > 0 && (
                                    <ol className="space-y-1.5">
                                        {steps.map((step, index) => (
                                            <li
                                                key={step.key}
                                                className="flex items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-3"
                                            >
                                                <span className="w-5 flex-none text-right text-xs font-semibold text-muted-foreground tabular-nums">
                                                    {index + 1}.
                                                </span>
                                                <Label
                                                    htmlFor={`rs-step-${step.key}`}
                                                    className="sr-only"
                                                >
                                                    {t('Step :n', {
                                                        n: index + 1,
                                                    })}
                                                </Label>
                                                <Input
                                                    id={`rs-step-${step.key}`}
                                                    dir="auto"
                                                    maxLength={LIMITS.step}
                                                    value={step.body}
                                                    onChange={(e) =>
                                                        setSteps((current) =>
                                                            current.map((s) =>
                                                                s.key ===
                                                                step.key
                                                                    ? {
                                                                          ...s,
                                                                          body: e
                                                                              .target
                                                                              .value,
                                                                      }
                                                                    : s,
                                                            ),
                                                        )
                                                    }
                                                    onBlur={() => {
                                                        if (!step.body.trim()) {
                                                            setSteps(
                                                                (current) =>
                                                                    current.filter(
                                                                        (s) =>
                                                                            s.key !==
                                                                            step.key,
                                                                    ),
                                                            );
                                                        }
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                            e.preventDefault();
                                                            stepInput.current?.focus();
                                                        }
                                                    }}
                                                    className="h-9 border-transparent bg-transparent shadow-none dark:bg-transparent"
                                                />
                                                {step.done && (
                                                    <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[#16A08E]/12 px-2 py-0.5 text-[11px] font-semibold text-[#0C7D6F] dark:text-[#5FD3C2]">
                                                        <Check className="size-3" />
                                                        {t('Ticked')}
                                                    </span>
                                                )}
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    className="text-muted-foreground"
                                                    disabled={index === 0}
                                                    onClick={() =>
                                                        moveStep(step.key, -1)
                                                    }
                                                    aria-label={t('Move up')}
                                                >
                                                    <ArrowUp />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    className="text-muted-foreground"
                                                    disabled={
                                                        index ===
                                                        steps.length - 1
                                                    }
                                                    onClick={() =>
                                                        moveStep(step.key, 1)
                                                    }
                                                    aria-label={t('Move down')}
                                                >
                                                    <ArrowDown />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    className="text-muted-foreground"
                                                    onClick={() =>
                                                        setSteps((current) =>
                                                            current.filter(
                                                                (s) =>
                                                                    s.key !==
                                                                    step.key,
                                                            ),
                                                        )
                                                    }
                                                    aria-label={t('Remove')}
                                                >
                                                    <X />
                                                </Button>
                                            </li>
                                        ))}
                                    </ol>
                                )}
                                {steps.length < LIMITS.steps ? (
                                    <div className="flex items-center gap-1.5 rounded-lg border border-dashed border-primary/40 bg-background py-1 pr-1 pl-3">
                                        <Plus className="size-4 flex-none text-primary" />
                                        <Label
                                            htmlFor="rs-step-new"
                                            className="sr-only"
                                        >
                                            {t('Add a step, then press Enter')}
                                        </Label>
                                        <Input
                                            id="rs-step-new"
                                            ref={stepInput}
                                            dir="auto"
                                            maxLength={LIMITS.step}
                                            value={stepDraft}
                                            onChange={(e) =>
                                                setStepDraft(e.target.value)
                                            }
                                            onKeyDown={(e) => {
                                                if (
                                                    e.key === 'Enter' &&
                                                    stepDraft.trim()
                                                ) {
                                                    e.preventDefault();
                                                    addSteps(stepDraft);
                                                }
                                            }}
                                            onPaste={(e) => {
                                                const text =
                                                    e.clipboardData.getData(
                                                        'text',
                                                    );

                                                // A pasted list: one step a line.
                                                if (text.includes('\n')) {
                                                    e.preventDefault();
                                                    addSteps(text);
                                                }
                                            }}
                                            placeholder={t(
                                                'Add a step, then press Enter',
                                            )}
                                            className="h-9 border-transparent bg-transparent shadow-none dark:bg-transparent"
                                        />
                                    </div>
                                ) : (
                                    <FieldError
                                        message={t(
                                            'You can add 50 steps at most.',
                                        )}
                                    />
                                )}
                                <FieldError message={firstServer('items')} />
                            </Section>

                            {/* 7 */}
                            <Section
                                n={7}
                                title={t('Notes')}
                                aside={t('optional')}
                            >
                                <Field
                                    id="rs-notes"
                                    label={t(
                                        'Shown in a highlighted box on the card.',
                                    )}
                                    muted
                                    counter={
                                        <Counter
                                            length={notes.length}
                                            max={LIMITS.notes}
                                        />
                                    }
                                    error={errorOf('notes', 'notes')}
                                >
                                    <Textarea
                                        id="rs-notes"
                                        dir="auto"
                                        rows={3}
                                        value={notes}
                                        onChange={(e) =>
                                            setNotes(e.target.value)
                                        }
                                        placeholder={t(
                                            'Anything important: budget limit, supplier to avoid, deadline reason…',
                                        )}
                                        aria-invalid={
                                            !!errorOf('notes', 'notes')
                                        }
                                        className="border-[#EFA22C]/40 bg-[#EFA22C]/8 dark:bg-[#EFA22C]/10"
                                    />
                                </Field>
                            </Section>
                        </div>

                        <aside
                            aria-label={t('Card preview')}
                            className="hidden w-80 flex-none overflow-y-auto border-l border-border bg-background p-5 lg:block"
                        >
                            <div className="sticky top-0 space-y-3">
                                <div>
                                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                        {t('Card preview')}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        {t(
                                            'This is how the card will look on the board.',
                                        )}
                                    </p>
                                </div>
                                <ResearchCardView card={preview} />
                                <p className="pt-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                    {t('Before you send')}
                                </p>
                                <ul className="space-y-2 rounded-xl border border-border p-3 text-sm">
                                    <CheckRow
                                        ok={!!title.trim()}
                                        required
                                        label={t('Product name')}
                                    />
                                    <CheckRow
                                        ok={!!manager}
                                        required
                                        label={t('Fulfilment manager')}
                                    />
                                    <CheckRow
                                        ok={!!dueOn}
                                        label={
                                            dueOn
                                                ? t('Due date')
                                                : t('No due date')
                                        }
                                    />
                                    <CheckRow
                                        ok={photos.length > 0}
                                        label={t(':count photo(s)', {
                                            count: photos.length,
                                        })}
                                    />
                                    <CheckRow
                                        ok={links.length > 0}
                                        label={t(':count link(s)', {
                                            count: links.length,
                                        })}
                                    />
                                    <CheckRow
                                        ok={preview.items_count > 0}
                                        label={t(':count step(s)', {
                                            count: preview.items_count,
                                        })}
                                    />
                                </ul>
                            </div>
                        </aside>
                    </div>

                    <footer className="flex flex-none flex-wrap items-center gap-2.5 border-t border-border bg-background px-4 py-3 sm:px-5">
                        <div className="flex min-w-0 flex-[1_1_220px] items-center gap-2.5 max-sm:basis-full">
                            {task && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="text-destructive hover:text-destructive"
                                    disabled={processing}
                                    onClick={() => setConfirm('delete')}
                                >
                                    <Trash2 />
                                    {t('Delete')}
                                </Button>
                            )}
                            <p
                                aria-live="polite"
                                className={cn(
                                    'min-w-0 text-sm text-muted-foreground',
                                    tried &&
                                        problemKeys.length > 0 &&
                                        'font-medium text-destructive',
                                )}
                            >
                                {processing
                                    ? null
                                    : tried && problemKeys.length > 0
                                      ? t('To fix: :list', {
                                            list: problemKeys
                                                .map((k) => problemNames[k])
                                                .join(', '),
                                        })
                                      : problemKeys.length === 0 && manager
                                        ? t('Ready · for :name', {
                                              name: manager.name,
                                          })
                                        : null}
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            className="max-sm:flex-1"
                            onClick={requestClose}
                            disabled={processing}
                        >
                            {t('Cancel')}
                        </Button>
                        <Button
                            type="button"
                            className="max-sm:flex-1"
                            onClick={submit}
                            disabled={processing || managers.length === 0}
                        >
                            {processing && <Spinner />}
                            {primaryLabel}
                        </Button>
                    </footer>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={confirm !== null}
                onOpenChange={(next: boolean) => !next && setConfirm(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {confirm === 'delete'
                                ? t('Delete this research card?')
                                : t('Discard your changes?')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {confirm === 'delete'
                                ? t(
                                      'Its photos, checklist and comments are deleted too. This can’t be undone.',
                                  )
                                : t(
                                      'What you typed in this form will be lost.',
                                  )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>
                            {confirm === 'delete'
                                ? t('Cancel')
                                : t('Keep editing')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => {
                                if (confirm === 'delete' && task) {
                                    router.delete(destroy(task.id).url);
                                }

                                onClose();
                            }}
                        >
                            {confirm === 'delete' ? t('Delete') : t('Discard')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

function Section({
    n,
    title,
    aside,
    children,
    ...drop
}: {
    n: number;
    title: string;
    aside?: string;
    children: ReactNode;
    onDragOver?: (event: DragEvent) => void;
    onDragLeave?: (event: DragEvent) => void;
    onDrop?: (event: DragEvent) => void;
}) {
    return (
        <section
            aria-label={title}
            className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5"
            {...drop}
        >
            <div className="flex items-center gap-2.5">
                <span className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground tabular-nums">
                    {n}
                </span>
                <h3 className="flex-1 text-[15px] font-semibold">{title}</h3>
                {aside && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {aside}
                    </span>
                )}
            </div>
            {children}
        </section>
    );
}

function Field({
    id,
    label,
    required = false,
    hideLabel = false,
    muted = false,
    counter,
    error,
    children,
}: {
    id: string;
    label: string;
    required?: boolean;
    hideLabel?: boolean;
    muted?: boolean;
    counter?: ReactNode;
    error?: string;
    children: ReactNode;
}) {
    return (
        <div className="space-y-1.5">
            <div className="flex items-baseline gap-2">
                <Label
                    htmlFor={id}
                    className={cn(
                        hideLabel && 'sr-only',
                        muted && 'text-xs font-normal text-muted-foreground',
                    )}
                >
                    {label}
                    {required && (
                        <span className="text-destructive" aria-hidden>
                            {' '}
                            *
                        </span>
                    )}
                </Label>
                <span className="ml-auto">{counter}</span>
            </div>
            {children}
            <FieldError message={error} />
        </div>
    );
}

function FieldError({ message }: { message?: string | null }) {
    if (!message) {
        return null;
    }

    return (
        <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
            <AlertCircle className="size-3.5 shrink-0" />
            {message}
        </p>
    );
}

function Counter({ length, max }: { length: number; max: number }) {
    return (
        <span
            className={cn(
                'text-xs text-muted-foreground tabular-nums',
                length > max * 0.9 && 'font-semibold text-[#A87110]',
                length > max && 'text-destructive',
            )}
        >
            {length.toLocaleString('en-US')} / {max.toLocaleString('en-US')}
        </span>
    );
}

/** One choice of a radio group, as a card. */
function ChoiceCard({
    id,
    value,
    media,
    title,
    hint,
    invalid = false,
}: {
    id: string;
    value: string;
    media: ReactNode;
    title: string;
    hint: string;
    invalid?: boolean;
}) {
    return (
        <Label
            htmlFor={id}
            className={cn(
                'flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-background p-3 font-normal transition-colors hover:bg-accent/50 has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary',
                invalid && 'border-destructive',
            )}
        >
            {media}
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                    {hint}
                </span>
            </span>
            <RadioGroupItem id={id} value={value} />
        </Label>
    );
}

function ManagerCard({
    manager,
    invalid,
}: {
    manager: ResearchManager;
    invalid: boolean;
}) {
    const { t } = useTranslation();
    const getInitials = useInitials();

    return (
        <ChoiceCard
            id={`rs-manager-${manager.id}`}
            value={String(manager.id)}
            invalid={invalid}
            media={
                <Avatar className="size-9">
                    <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                        {getInitials(manager.name)}
                    </AvatarFallback>
                </Avatar>
            }
            title={manager.name}
            hint={
                manager.businesses === 0
                    ? t('No business yet')
                    : manager.businesses === 1
                      ? t('1 business')
                      : t(':count businesses', { count: manager.businesses })
            }
        />
    );
}

function CheckRow({
    ok,
    label,
    required = false,
}: {
    ok: boolean;
    label: string;
    required?: boolean;
}) {
    return (
        <li className="flex items-center gap-2">
            {ok ? (
                <Check className="size-4 text-[#16A08E]" strokeWidth={2.5} />
            ) : (
                <Circle className="size-4 text-muted-foreground/50" />
            )}
            <span className={cn(!ok && 'text-muted-foreground')}>{label}</span>
            {required && !ok && <span className="text-destructive">*</span>}
        </li>
    );
}
