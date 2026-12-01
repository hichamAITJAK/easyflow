import { router } from '@inertiajs/react';
import {
    Check,
    ChevronLeft,
    ChevronRight,
    Download,
    Loader2,
    Mic,
    Pencil,
    Trash2,
    X,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { AudioPlayer, VideoPlayer } from '@/components/reviews/media-players';
import { AdsBadge, ProductThumb } from '@/components/reviews/review-card';
import {
    KIND_ICONS,
    KIND_LABELS,
    REVIEW_SOURCES,
    SOURCE_LABELS,
    formatDuration,
} from '@/components/reviews/review-kind';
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
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { destroy, update } from '@/routes/reviews';
import type { Review, ReviewSource } from '@/types/review';

const ROLE_LABELS: Record<string, string> = {
    admin: 'Admin',
    confirmation_agent: 'Confirmation agent',
    account_manager: 'Account manager',
};

type Draft = {
    text: string;
    transcript: string;
    customer_name: string;
    customer_city: string;
    source: ReviewSource;
    note: string;
    consent: boolean;
};

/**
 * One review in full: the screenshot at a readable size (zoomable), the
 * voice message or video playing, or the customer's words, beside
 * everything saved with it. Arrows move through the list the review was
 * opened from, so picking the best three of a product needs no closing
 * and reopening.
 */
export function ReviewDetailsDialog({
    reviews,
    reviewId,
    onSelect,
    onClose,
}: {
    /** The list being browsed, in its order on screen. */
    reviews: Review[];
    /** The review shown; null closes the popup. */
    reviewId: number | null;
    onSelect: (id: number) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const index = reviews.findIndex((entry) => entry.id === reviewId);
    const review = index === -1 ? null : reviews[index];

    return (
        <Dialog
            open={review !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent
                showCloseButton={false}
                aria-describedby={undefined}
                className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(92vh,860px)] sm:max-w-[1100px] sm:rounded-2xl"
            >
                {review && (
                    <ReviewDetails
                        // Zoom, the chosen screenshot and edit mode belong
                        // to one review.
                        key={review.id}
                        review={review}
                        position={index + 1}
                        total={reviews.length}
                        onPrevious={
                            index > 0
                                ? () => onSelect(reviews[index - 1].id)
                                : undefined
                        }
                        onNext={
                            index < reviews.length - 1
                                ? () => onSelect(reviews[index + 1].id)
                                : undefined
                        }
                        onClose={onClose}
                    />
                )}
                {!review && (
                    <DialogTitle className="sr-only">
                        {t('Customer review')}
                    </DialogTitle>
                )}
            </DialogContent>
        </Dialog>
    );
}

function ReviewDetails({
    review,
    position,
    total,
    onPrevious,
    onNext,
    onClose,
}: {
    review: Review;
    position: number;
    total: number;
    onPrevious?: () => void;
    onNext?: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [zoom, setZoom] = useState(1);
    const [shot, setShot] = useState(0);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [saving, setSaving] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const editing = draft !== null;
    const KindIcon = KIND_ICONS[review.kind];
    const file = review.files[Math.min(shot, review.files.length - 1)];

    // Left and right arrows move through the list, except while typing.
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;

            if (
                editing ||
                confirming ||
                target?.closest('input, textarea, select, [role="combobox"]')
            ) {
                return;
            }

            if (event.key === 'ArrowLeft') {
                onPrevious?.();
            } else if (event.key === 'ArrowRight') {
                onNext?.();
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [editing, confirming, onPrevious, onNext]);

    const startEdit = () =>
        setDraft({
            text: review.text ?? '',
            transcript: review.transcript ?? '',
            customer_name: review.customer_name ?? '',
            customer_city: review.customer_city ?? '',
            source: review.source,
            note: review.note ?? '',
            consent: review.consent,
        });

    const saveEdit = () => {
        if (!draft) {
            return;
        }

        setSaving(true);
        router.patch(
            update(review.id).url,
            {
                ...draft,
                ...(review.kind === 'text'
                    ? { transcript: null }
                    : { text: undefined }),
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => setDraft(null),
                onFinish: () => setSaving(false),
            },
        );
    };

    const remove = () => {
        setDeleting(true);
        router.delete(destroy(review.id).url, {
            preserveScroll: true,
            preserveState: true,
            // The list reloads without it, which closes the popup.
            onFinish: () => {
                setDeleting(false);
                setConfirming(false);
            },
        });
    };

    const textDraftInvalid =
        draft !== null &&
        review.kind === 'text' &&
        (draft.text.trim() === '' || draft.text.length > 2000);

    return (
        <>
            <header className="flex flex-none items-center gap-3 border-b px-4 py-3 sm:px-5">
                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-primary/10 px-2 text-[11px] font-bold whitespace-nowrap text-primary">
                    <KindIcon className="size-3" aria-hidden />
                    {t(KIND_LABELS[review.kind])}
                </span>
                <DialogTitle className="text-base font-bold">
                    {t('Customer review')}{' '}
                    <span className="text-sm font-normal text-muted-foreground tabular-nums">
                        · {t(':position of :total', { position, total })}
                    </span>
                </DialogTitle>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-auto size-11 flex-none text-muted-foreground"
                    aria-label={t('Close')}
                    onClick={onClose}
                >
                    <X className="size-[18px]" />
                </Button>
            </header>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
                {/* ---------------- what the customer sent ---------------- */}
                <div className="relative flex min-h-[56vh] min-w-0 flex-none flex-col bg-muted md:min-h-0 md:flex-1">
                    {review.kind === 'screenshot' && file && (
                        <>
                            <div
                                className={cn(
                                    'flex min-h-0 flex-1 items-start overflow-auto px-5 pt-5 pb-[70px]',
                                    zoom > 1.6
                                        ? 'justify-start'
                                        : 'justify-center',
                                )}
                            >
                                {/* A chat screenshot is tall and narrow: shown
                                    at a readable width and scrolled, never
                                    shrunk to fit the frame. */}
                                <img
                                    src={file.url}
                                    alt={`${t(KIND_LABELS.screenshot)} ${shot + 1}`}
                                    onClick={() => setZoom(zoom > 1 ? 1 : 2)}
                                    style={{ width: Math.round(380 * zoom) }}
                                    className={cn(
                                        'block h-auto max-w-none rounded-[10px] shadow-lg transition-[width] duration-150',
                                        zoom > 1
                                            ? 'cursor-zoom-out'
                                            : 'cursor-zoom-in',
                                    )}
                                />
                            </div>
                            <div className="absolute bottom-3.5 left-1/2 z-[2] flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card p-1 shadow-lg">
                                <ZoomButton
                                    label={t('Zoom out')}
                                    onClick={() =>
                                        setZoom((value) =>
                                            Math.max(0.5, value - 0.25),
                                        )
                                    }
                                >
                                    <ZoomOut className="size-[18px]" />
                                </ZoomButton>
                                <span className="min-w-[46px] text-center text-xs font-semibold tabular-nums">
                                    {Math.round(zoom * 100)}%
                                </span>
                                <ZoomButton
                                    label={t('Zoom in')}
                                    onClick={() =>
                                        setZoom((value) =>
                                            Math.min(3, value + 0.25),
                                        )
                                    }
                                >
                                    <ZoomIn className="size-[18px]" />
                                </ZoomButton>
                                <button
                                    type="button"
                                    onClick={() => setZoom(1)}
                                    className="h-9 rounded-full px-2.5 text-xs font-semibold hover:bg-accent"
                                >
                                    {t('Fit')}
                                </button>
                            </div>
                            {review.files.length > 1 && (
                                <div className="flex flex-none gap-2 overflow-x-auto border-t bg-card px-3.5 py-2.5">
                                    {review.files.map((entry, position) => (
                                        <button
                                            key={entry.id}
                                            type="button"
                                            aria-current={position === shot}
                                            aria-label={`${t(KIND_LABELS.screenshot)} ${position + 1}`}
                                            onClick={() => {
                                                setShot(position);
                                                setZoom(1);
                                            }}
                                            className="flex-none rounded-lg border-2 border-transparent aria-[current=true]:border-primary"
                                        >
                                            <img
                                                src={entry.url}
                                                alt=""
                                                className="block h-16 w-11 rounded-md object-cover object-top"
                                            />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </>
                    )}

                    {review.kind === 'voice' && file && (
                        <div className="flex flex-1 items-center justify-center p-6">
                            <div className="flex w-[min(520px,100%)] flex-col items-center gap-3.5 text-primary">
                                <span className="flex size-20 items-center justify-center rounded-full bg-card">
                                    <Mic className="size-[34px]" aria-hidden />
                                </span>
                                <b>
                                    {t('Voice message')}
                                    {file.duration !== null &&
                                        ` · ${formatDuration(file.duration)}`}
                                </b>
                                <AudioPlayer
                                    src={file.url}
                                    duration={file.duration}
                                    className="w-full p-[18px] text-foreground"
                                />
                            </div>
                        </div>
                    )}

                    {review.kind === 'video' && file && (
                        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
                            <div className="aspect-[9/16] h-[min(100%,640px)] max-h-[70vh] overflow-hidden rounded-2xl shadow-lg">
                                <VideoPlayer
                                    src={file.url}
                                    duration={file.duration}
                                    downloadUrl={`${file.url}?download=1`}
                                />
                            </div>
                        </div>
                    )}

                    {review.kind === 'text' && (
                        <div className="flex flex-1 items-center justify-center p-6">
                            <p
                                dir="auto"
                                className="max-w-[560px] rounded-2xl bg-card p-7 text-xl leading-relaxed whitespace-pre-wrap shadow-lg"
                            >
                                {review.text}
                            </p>
                        </div>
                    )}

                    <NavArrow
                        side="left"
                        label={t('Previous review')}
                        onClick={onPrevious}
                    />
                    <NavArrow
                        side="right"
                        label={t('Next review')}
                        onClick={onNext}
                    />
                </div>

                {/* ---------------- everything saved with it ---------------- */}
                <aside className="flex flex-none flex-col border-t bg-card md:w-[360px] md:overflow-y-auto md:border-t-0 md:border-l">
                    {draft ? (
                        <>
                            <div className="grid gap-3.5 px-[18px] py-4">
                                {review.kind === 'text' ? (
                                    <Field
                                        id="edit-text"
                                        label={t("The customer's words")}
                                    >
                                        <Textarea
                                            id="edit-text"
                                            dir="auto"
                                            rows={5}
                                            value={draft.text}
                                            onChange={(event) =>
                                                setDraft({
                                                    ...draft,
                                                    text: event.target.value,
                                                })
                                            }
                                            aria-invalid={textDraftInvalid}
                                            className="rounded-[10px]"
                                        />
                                    </Field>
                                ) : (
                                    <Field
                                        id="edit-transcript"
                                        label={t('What the customer said')}
                                    >
                                        <Textarea
                                            id="edit-transcript"
                                            dir="auto"
                                            rows={3}
                                            maxLength={2000}
                                            value={draft.transcript}
                                            onChange={(event) =>
                                                setDraft({
                                                    ...draft,
                                                    transcript:
                                                        event.target.value,
                                                })
                                            }
                                            className="rounded-[10px]"
                                        />
                                    </Field>
                                )}
                                <Field
                                    id="edit-customer"
                                    label={t('Customer name')}
                                >
                                    <Input
                                        id="edit-customer"
                                        dir="auto"
                                        maxLength={255}
                                        value={draft.customer_name}
                                        onChange={(event) =>
                                            setDraft({
                                                ...draft,
                                                customer_name:
                                                    event.target.value,
                                            })
                                        }
                                        className="h-11 rounded-[10px]"
                                    />
                                </Field>
                                <Field
                                    id="edit-city"
                                    label={t('Customer city')}
                                >
                                    <Input
                                        id="edit-city"
                                        maxLength={255}
                                        value={draft.customer_city}
                                        onChange={(event) =>
                                            setDraft({
                                                ...draft,
                                                customer_city:
                                                    event.target.value,
                                            })
                                        }
                                        className="h-11 rounded-[10px]"
                                    />
                                </Field>
                                <Field id="edit-source" label={t('Source')}>
                                    <Select
                                        value={draft.source}
                                        onValueChange={(value) =>
                                            setDraft({
                                                ...draft,
                                                source: value as ReviewSource,
                                            })
                                        }
                                    >
                                        <SelectTrigger
                                            id="edit-source"
                                            className="h-11! w-full rounded-[10px]"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {REVIEW_SOURCES.map((entry) => (
                                                <SelectItem
                                                    key={entry}
                                                    value={entry}
                                                >
                                                    {t(SOURCE_LABELS[entry])}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </Field>
                                <Field id="edit-note" label={t('Note')}>
                                    <Input
                                        id="edit-note"
                                        maxLength={255}
                                        value={draft.note}
                                        onChange={(event) =>
                                            setDraft({
                                                ...draft,
                                                note: event.target.value,
                                            })
                                        }
                                        className="h-11 rounded-[10px]"
                                    />
                                </Field>
                                <label className="flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3">
                                    <Checkbox
                                        className="mt-0.5 size-5"
                                        checked={draft.consent}
                                        onCheckedChange={(value) =>
                                            setDraft({
                                                ...draft,
                                                consent: value === true,
                                            })
                                        }
                                    />
                                    <b>
                                        {t(
                                            'The customer agreed to be used in ads',
                                        )}
                                    </b>
                                </label>
                            </div>
                            <div className="sticky bottom-0 mt-auto flex gap-2 border-t bg-card px-[18px] py-3.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11 rounded-xl"
                                    disabled={saving}
                                    onClick={() => setDraft(null)}
                                >
                                    {t('Cancel')}
                                </Button>
                                <span className="flex-1" />
                                <Button
                                    type="button"
                                    className="h-11 rounded-xl font-bold"
                                    disabled={saving || textDraftInvalid}
                                    onClick={saveEdit}
                                >
                                    {saving ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <Check />
                                    )}
                                    {t('Save')}
                                </Button>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex items-center gap-3 border-b px-[18px] py-4">
                                <ProductThumb
                                    src={review.product.thumbnail}
                                    name={review.product.name}
                                    className="size-[52px] rounded-xl"
                                />
                                <div className="min-w-0 flex-1">
                                    <b className="block truncate">
                                        {review.product.name}
                                    </b>
                                    {review.product.store && (
                                        <span className="text-xs text-muted-foreground">
                                            {review.product.store}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <dl>
                                <Row label={t('Customer')}>
                                    <span dir="auto">
                                        {review.customer_name ?? '—'}
                                    </span>
                                    {review.customer_city && (
                                        <span className="font-normal text-muted-foreground">
                                            {' '}
                                            · {review.customer_city}
                                        </span>
                                    )}
                                </Row>
                                <Row label={t('Order')}>
                                    {review.order ? (
                                        <span className="font-mono">
                                            {review.order.reference ??
                                                `#${review.order.id}`}
                                        </span>
                                    ) : (
                                        '—'
                                    )}
                                </Row>
                                <Row label={t('Source')}>
                                    {t(SOURCE_LABELS[review.source])}
                                </Row>
                                <Row label={t('Ads')}>
                                    {review.consent ? (
                                        <AdsBadge />
                                    ) : (
                                        <span className="font-normal text-muted-foreground">
                                            {t('Not for ads')}
                                        </span>
                                    )}
                                </Row>
                                {review.kind !== 'text' && (
                                    <Row label={t('What the customer said')}>
                                        {review.transcript ? (
                                            <span dir="auto">
                                                {review.transcript}
                                            </span>
                                        ) : (
                                            '—'
                                        )}
                                    </Row>
                                )}
                                <Row label={t('Note')}>
                                    {review.note ?? '—'}
                                </Row>
                                <Row label={t('Added by')}>
                                    {review.author ? (
                                        <>
                                            {review.author.name}
                                            <span className="font-normal text-muted-foreground">
                                                {' '}
                                                ·{' '}
                                                {t(
                                                    ROLE_LABELS[
                                                        review.author.role
                                                    ] ?? review.author.role,
                                                )}
                                            </span>
                                        </>
                                    ) : (
                                        '—'
                                    )}
                                </Row>
                                <Row label={t('Added on')}>
                                    {review.created_at
                                        ? formatDateTime(review.created_at)
                                        : '—'}
                                </Row>
                            </dl>
                            <div className="sticky bottom-0 mt-auto flex flex-wrap gap-2 border-t bg-card px-[18px] py-3.5">
                                {file ? (
                                    <Button
                                        asChild
                                        variant="outline"
                                        size="icon"
                                        className="size-11 rounded-xl"
                                    >
                                        <a
                                            href={`${file.url}?download=1`}
                                            aria-label={t('Download')}
                                            title={t('Download')}
                                        >
                                            <Download />
                                        </a>
                                    </Button>
                                ) : (
                                    review.text && (
                                        <Button
                                            asChild
                                            variant="outline"
                                            size="icon"
                                            className="size-11 rounded-xl"
                                        >
                                            <a
                                                href={`data:text/plain;charset=utf-8,${encodeURIComponent(review.text)}`}
                                                download={`review-${review.id}.txt`}
                                                aria-label={t('Download')}
                                                title={t('Download')}
                                            >
                                                <Download />
                                            </a>
                                        </Button>
                                    )
                                )}
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11 rounded-xl"
                                    onClick={startEdit}
                                >
                                    <Pencil />
                                    {t('Edit details')}
                                </Button>
                                <span className="flex-1" />
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11 rounded-xl border-destructive/30 text-destructive-text hover:text-destructive-text"
                                    onClick={() => setConfirming(true)}
                                >
                                    <Trash2 />
                                    {t('Delete')}
                                </Button>
                            </div>
                        </>
                    )}
                </aside>
            </div>

            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('Delete this review?')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t(
                                'The file is deleted too. This can’t be undone.',
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>
                            {t('Cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            className={buttonVariants({
                                variant: 'destructive',
                            })}
                            disabled={deleting}
                            onClick={(event) => {
                                event.preventDefault();
                                remove();
                            }}
                        >
                            {deleting && <Loader2 className="animate-spin" />}
                            {t('Delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

function Row({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex gap-3 border-b px-[18px] py-3">
            <dt className="w-[104px] flex-none pt-0.5 text-xs text-muted-foreground">
                {label}
            </dt>
            <dd className="min-w-0 flex-1 font-medium break-words">
                {children}
            </dd>
        </div>
    );
}

function Field({
    id,
    label,
    children,
}: {
    id: string;
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div>
            <Label
                htmlFor={id}
                className="mb-1 block text-[13px] font-medium text-foreground/80"
            >
                {label}
            </Label>
            {children}
        </div>
    );
}

function ZoomButton({
    label,
    onClick,
    children,
}: {
    label: string;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="flex size-9 items-center justify-center rounded-full hover:bg-accent"
        >
            {children}
        </button>
    );
}

function NavArrow({
    side,
    label,
    onClick,
}: {
    side: 'left' | 'right';
    label: string;
    onClick?: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={!onClick}
            onClick={onClick}
            className={cn(
                'absolute top-1/2 z-[3] flex size-11 -translate-y-1/2 items-center justify-center rounded-full border bg-card shadow-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-35',
                side === 'left' ? 'left-3' : 'right-3',
            )}
        >
            {side === 'left' ? <ChevronLeft /> : <ChevronRight />}
        </button>
    );
}
