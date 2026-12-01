import {
    AlertTriangle,
    Check,
    ChevronDown,
    ChevronRight,
    Link2,
    Loader2,
    Plus,
    Upload,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayer, VideoPlayer } from '@/components/reviews/media-players';
import { ProductThumb, ReviewCard } from '@/components/reviews/review-card';
import {
    KIND_ICONS,
    KIND_LABELS,
    REVIEW_KINDS,
    REVIEW_SOURCES,
    SOURCE_LABELS,
    formatDuration,
    formatFileSize,
} from '@/components/reviews/review-kind';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import { store as storeReview } from '@/routes/reviews';
import type { Order } from '@/types';
import type {
    Review,
    ReviewKind,
    ReviewLimits,
    ReviewProductOption,
    ReviewStoreOption,
    ReviewSource,
} from '@/types/review';

/** The order a review is being added from, when it starts from one. */
export type ReviewOrderContext = {
    id: number;
    reference: string | null;
    customer_name?: string | null;
    customer_city?: string | null;
    /** The order's products a review can be about. */
    products: ReviewProductOption[];
};

/**
 * What the popup needs from an order: its customer, and the products a
 * review can be about. Lines not linked to a product are left out; with
 * none linked there is nothing to attach a review to, hence null.
 */
export function reviewContextFromOrder(
    order: Order,
): ReviewOrderContext | null {
    const products = new Map<number, ReviewProductOption>();

    (order.items ?? []).forEach((item) => {
        if (item.product_id !== null && !products.has(item.product_id)) {
            products.set(item.product_id, {
                id: item.product_id,
                name: item.product?.name ?? item.product_name_snapshot,
                thumbnail: item.product?.thumbnail ?? null,
                store: order.store?.name ?? null,
            });
        }
    });

    if (products.size === 0) {
        return null;
    }

    return {
        id: order.id,
        reference: order.reference,
        customer_name: order.customer_name ?? null,
        customer_city: order.customer_city,
        products: [...products.values()],
    };
}

/** Mirrors ReviewKind on the server; the page passes the server's own. */
const DEFAULT_LIMITS: ReviewLimits = {
    screenshot: {
        extensions: ['jpg', 'jpeg', 'png', 'webp'],
        maxBytes: 5 * 1048576,
    },
    voice: {
        extensions: ['ogg', 'opus', 'oga', 'm4a', 'mp3'],
        maxBytes: 10 * 1048576,
    },
    video: { extensions: ['mp4', 'mov'], maxBytes: 50 * 1048576 },
};

const MAX_VIDEO_SECONDS = 10;
const MAX_SCREENSHOTS = 10;
const MAX_TEXT = 2000;

type FileKind = Exclude<ReviewKind, 'text'>;

type PickedFile = {
    id: string;
    file: File;
    /** Object URL, for the preview and the players. */
    url: string;
    duration: number | null;
    /** Why the file is refused; null when it is fine. */
    error: string | null;
};

const extensionOf = (name: string) =>
    (name.split('.').pop() ?? '').toLowerCase();

function csrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/** Reads how long a voice message or a video lasts, from the file itself. */
function readDuration(url: string, kind: FileKind): Promise<number | null> {
    return new Promise((resolve) => {
        const media = document.createElement(
            kind === 'video' ? 'video' : 'audio',
        );
        media.preload = 'metadata';
        media.onloadedmetadata = () =>
            resolve(Number.isFinite(media.duration) ? media.duration : null);
        media.onerror = () => resolve(null);
        media.src = url;
    });
}

/**
 * Save what a happy customer sent: choose the product, add the
 * screenshots, voice message, video or words, and save. Everything else
 * is optional and folded away, because the usual case is "one screenshot,
 * one product, save", often from a phone between two calls.
 */
export function AddReviewDialog({
    open,
    onOpenChange,
    products,
    stores,
    order = null,
    initialProductId,
    limits = DEFAULT_LIMITS,
    onSaved,
    onView,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Every product of the business; not needed when adding from an order. */
    products?: ReviewProductOption[];
    /**
     * The stores to choose from before a product: this person's own.
     * Not needed when adding from an order.
     */
    stores?: ReviewStoreOption[];
    order?: ReviewOrderContext | null;
    initialProductId?: number | null;
    limits?: ReviewLimits;
    onSaved?: (review: Review) => void;
    /** Opens the saved review in full, when the page can. */
    onView?: (review: Review) => void;
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    // Remounts the form for "Add another": a clean start, same product.
    const [round, setRound] = useState(0);
    const [keptProduct, setKeptProduct] = useState<number | null>(null);

    return (
        <Dialog
            open={open}
            // While files upload, closing would hide whether it was saved.
            onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}
        >
            <DialogContent
                showCloseButton={false}
                aria-describedby={undefined}
                className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[min(92vh,900px)] sm:max-w-[720px] sm:rounded-2xl"
            >
                <header className="flex flex-none items-center gap-3 border-b px-4 py-3.5 sm:px-5">
                    <span className="flex size-10 flex-none items-center justify-center rounded-[10px] bg-primary/10 text-primary">
                        <Plus className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                        <DialogTitle className="text-lg leading-tight font-bold">
                            {t('Add review')}
                        </DialogTitle>
                        {order && (
                            <p className="truncate text-xs text-muted-foreground">
                                {t('From order :order', {
                                    order: order.reference ?? `#${order.id}`,
                                })}
                            </p>
                        )}
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="ml-auto size-11 flex-none text-muted-foreground"
                        aria-label={t('Close')}
                        disabled={busy}
                        onClick={() => onOpenChange(false)}
                    >
                        <X className="size-[18px]" />
                    </Button>
                </header>

                {open && (
                    <AddReviewForm
                        key={`${order?.id ?? 'none'}-${round}`}
                        products={order ? order.products : (products ?? [])}
                        stores={order ? [] : (stores ?? [])}
                        order={order}
                        initialProductId={
                            keptProduct ?? initialProductId ?? null
                        }
                        limits={limits}
                        onBusyChange={setBusy}
                        onSaved={onSaved}
                        onClose={() => {
                            setKeptProduct(null);
                            onOpenChange(false);
                        }}
                        onAnother={(productId) => {
                            setKeptProduct(productId);
                            setRound((value) => value + 1);
                        }}
                        onView={
                            onView
                                ? (review) => {
                                      setKeptProduct(null);
                                      onOpenChange(false);
                                      onView(review);
                                  }
                                : undefined
                        }
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function AddReviewForm({
    products,
    stores,
    order,
    initialProductId,
    limits,
    onBusyChange,
    onSaved,
    onClose,
    onAnother,
    onView,
}: {
    products: ReviewProductOption[];
    stores: ReviewStoreOption[];
    order: ReviewOrderContext | null;
    initialProductId: number | null;
    limits: ReviewLimits;
    onBusyChange: (busy: boolean) => void;
    onSaved?: (review: Review) => void;
    onClose: () => void;
    onAnother: (productId: number) => void;
    onView?: (review: Review) => void;
}) {
    const { t } = useTranslation();
    const fileInput = useRef<HTMLInputElement>(null);

    // Outside this person's stores, a product is not offered at all.
    const pickable = useMemo(
        () => products.filter((entry) => entry.can_review !== false),
        [products],
    );
    // From the Reviews page the store comes first, then its products,
    // as in the order form. An order already says which products.
    const byStore = order === null && stores.length > 0;

    const [productId, setProductId] = useState<number | null>(() => {
        if (
            initialProductId &&
            pickable.some((p) => p.id === initialProductId)
        ) {
            return initialProductId;
        }

        return !byStore && pickable.length === 1 ? pickable[0].id : null;
    });
    const [storeId, setStoreId] = useState<number | null>(() => {
        if (!byStore) {
            return null;
        }

        const chosen = pickable.find((p) => p.id === initialProductId);

        // The product already chosen says the store; a single store
        // needs no choosing.
        return (
            chosen?.store_id ??
            (chosen || stores.length === 1 ? stores[0].id : null)
        );
    });
    // The chosen store's products, and the ones added by hand, which
    // belong to no store.
    const choices = useMemo(
        () =>
            !byStore
                ? pickable
                : storeId === null
                  ? []
                  : pickable.filter(
                        (entry) =>
                            entry.store_id === storeId ||
                            entry.store_id == null,
                    ),
        [byStore, pickable, storeId],
    );
    // An order with several products asks first which one this is about.
    const [picking, setPicking] = useState(
        order !== null && productId === null && products.length > 1,
    );
    const [pickerOpen, setPickerOpen] = useState(false);
    const [kind, setKind] = useState<ReviewKind>('screenshot');
    const [files, setFiles] = useState<PickedFile[]>([]);
    const [text, setText] = useState('');
    const [more, setMore] = useState(false);
    const [customer, setCustomer] = useState(order?.customer_name ?? '');
    const [city, setCity] = useState(order?.customer_city ?? '');
    const [source, setSource] = useState<ReviewSource>('whatsapp');
    const [note, setNote] = useState('');
    const [transcript, setTranscript] = useState('');
    const [consent, setConsent] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [saving, setSaving] = useState(false);
    const [progress, setProgress] = useState(0);
    const [failure, setFailure] = useState<string | null>(null);
    const [saved, setSaved] = useState<Review | null>(null);

    // Object URLs are released when the form goes away.
    const urls = useRef<string[]>([]);
    useEffect(
        () => () => urls.current.forEach((url) => URL.revokeObjectURL(url)),
        [],
    );

    const product = pickable.find((entry) => entry.id === productId) ?? null;
    const good = files.filter((entry) => entry.error === null);
    const refused = files.filter((entry) => entry.error !== null);

    const limitLabel = (fileKind: FileKind) =>
        limits[fileKind].extensions
            .filter((ext) => !['jpeg', 'opus', 'oga'].includes(ext))
            .map((ext) => ext.toUpperCase())
            .join(', ');

    const kindOfFile = (file: File): FileKind | null => {
        const extension = extensionOf(file.name);

        return (
            (['screenshot', 'voice', 'video'] as FileKind[]).find((entry) =>
                limits[entry].extensions.includes(extension),
            ) ?? null
        );
    };

    const addFiles = (list: FileList | File[]) => {
        const incoming = Array.from(list);

        if (incoming.length === 0 || saving) {
            return;
        }

        // Nothing chosen yet: follow what the agent picked rather than
        // refuse it for being the "wrong" kind.
        let target = kind;

        if (good.length === 0) {
            const detected = kindOfFile(incoming[0]);

            if (detected) {
                target = detected;
            }
        }

        if (target === 'text') {
            target = kindOfFile(incoming[0]) ?? 'screenshot';
        }

        const fileKind = target as FileKind;
        const limit = limits[fileKind];

        const picked: PickedFile[] = incoming.map((file) => {
            const extension = extensionOf(file.name);
            let error: string | null = null;

            if (!limit.extensions.includes(extension)) {
                error = t('Wrong format: :ext. Use :allowed.', {
                    ext: `.${extension || '?'}`,
                    allowed: limitLabel(fileKind),
                });
            } else if (file.size > limit.maxBytes) {
                error = t('Too large: :size. The limit is :limit per file.', {
                    size: formatFileSize(file.size),
                    limit: formatFileSize(limit.maxBytes),
                });
            }

            const url = error === null ? URL.createObjectURL(file) : '';

            if (url) {
                urls.current.push(url);
            }

            return {
                id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
                file,
                url,
                duration: null,
                error,
            };
        });

        setKind(fileKind);
        setFailure(null);
        setFiles((current) => {
            // Screenshots add up; a voice message or a video is one file.
            const kept =
                fileKind === 'screenshot' && kind === 'screenshot'
                    ? current
                    : [];
            const next = [...kept, ...picked];
            const fine = next.filter((entry) => entry.error === null);

            if (fileKind === 'screenshot' && fine.length > MAX_SCREENSHOTS) {
                const extra = new Set(
                    fine.slice(MAX_SCREENSHOTS).map((entry) => entry.id),
                );

                return next.map((entry) =>
                    extra.has(entry.id)
                        ? {
                              ...entry,
                              error: t(
                                  'One review holds :count screenshots at most.',
                                  { count: MAX_SCREENSHOTS },
                              ),
                          }
                        : entry,
                );
            }

            if (fileKind !== 'screenshot' && fine.length > 1) {
                const first = fine[0].id;

                return next.filter(
                    (entry) => entry.error !== null || entry.id === first,
                );
            }

            return next;
        });

        // Length is only known once the browser has read the file.
        if (fileKind !== 'screenshot') {
            picked
                .filter((entry) => entry.error === null)
                .forEach((entry) => {
                    void readDuration(entry.url, fileKind).then((duration) => {
                        setFiles((current) =>
                            current.map((other) =>
                                other.id !== entry.id
                                    ? other
                                    : {
                                          ...other,
                                          duration,
                                          error:
                                              fileKind === 'video' &&
                                              duration !== null &&
                                              duration > MAX_VIDEO_SECONDS + 0.4
                                                  ? t(
                                                        'Too long: :seconds s. Videos must be 10 seconds or less.',
                                                        {
                                                            seconds:
                                                                Math.round(
                                                                    duration,
                                                                ),
                                                        },
                                                    )
                                                  : other.error,
                                      },
                            ),
                        );
                    });
                });
        }
    };

    const removeFile = (id: string) =>
        setFiles((current) => current.filter((entry) => entry.id !== id));

    const chooseKind = (next: ReviewKind) => {
        if (next === kind || saving) {
            return;
        }

        setKind(next);
        setFiles([]);
        setFailure(null);
    };

    // ---- what the footer says, and whether Save is allowed
    let ready = false;
    let summary: string;

    if (productId === null) {
        summary = t('Choose a product');
    } else if (kind === 'text') {
        const length = text.trim().length;

        if (length === 0) {
            summary = t('Type the customer’s words to save');
        } else if (text.length > MAX_TEXT) {
            summary = t('Too long: :count / 2,000 characters.', {
                count: text.length,
            });
        } else {
            ready = true;
            summary = t(':count characters', { count: length });
        }
    } else if (good.length === 0) {
        summary = t('Add a file to save');
    } else {
        ready = true;
        summary =
            kind === 'screenshot'
                ? t(
                      good.length === 1
                          ? ':count screenshot ready'
                          : ':count screenshots ready',
                      { count: good.length },
                  )
                : kind === 'voice'
                  ? t('Voice message ready')
                  : t('Video ready');
    }

    const save = () => {
        if (!ready || saving || productId === null) {
            return;
        }

        const body = new FormData();
        body.append('product_id', String(productId));
        body.append('kind', kind);

        if (order) {
            body.append('order_id', String(order.id));
        }

        if (kind === 'text') {
            body.append('text', text.trim());
        } else {
            good.forEach((entry) => body.append('files[]', entry.file));

            if (good[0]?.duration != null) {
                body.append('duration', good[0].duration.toFixed(2));
            }

            body.append('transcript', transcript.trim());
        }

        body.append('customer_name', customer.trim());
        body.append('customer_city', city.trim());
        body.append('source', source);
        body.append('note', note.trim());
        body.append('consent', consent ? '1' : '0');

        setSaving(true);
        onBusyChange(true);
        setFailure(null);
        setProgress(0);

        // XMLHttpRequest, not fetch: it reports how much has been sent.
        const request = new XMLHttpRequest();
        request.open('POST', storeReview().url);
        request.setRequestHeader('Accept', 'application/json');
        request.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        request.setRequestHeader('X-XSRF-TOKEN', csrfToken());
        request.withCredentials = true;

        const finish = () => {
            setSaving(false);
            onBusyChange(false);
        };

        request.upload.onprogress = (event) => {
            if (event.lengthComputable) {
                setProgress(event.loaded / event.total);
            }
        };

        request.onload = () => {
            finish();

            let payload: {
                review?: Review;
                message?: string;
                errors?: Record<string, string[]>;
            } = {};

            try {
                payload = JSON.parse(request.responseText);
            } catch {
                // An HTML error page from the host: the generic text stands.
            }

            if (request.status === 201 && payload.review) {
                setSaved(payload.review);
                onSaved?.(payload.review);

                return;
            }

            if (request.status === 413) {
                setFailure(
                    t(
                        'The server refused the upload: the file is larger than it accepts.',
                    ),
                );

                return;
            }

            if (request.status === 419) {
                setFailure(
                    t(
                        'Your session expired. Reload the page and sign in again.',
                    ),
                );

                return;
            }

            const first = payload.errors
                ? Object.values(payload.errors)[0]?.[0]
                : undefined;

            setFailure(
                first ??
                    payload.message ??
                    t('The review was not saved. Try again.'),
            );
        };

        request.onerror = () => {
            finish();
            setFailure(
                t(
                    'Upload failed. Check the connection and press Retry. Nothing was lost.',
                ),
            );
        };

        request.send(body);
    };

    // ------------------------------------------------------------ saved
    if (saved) {
        return (
            <>
                <div className="flex min-h-0 flex-1 flex-col items-center gap-2.5 overflow-y-auto bg-muted/40 px-4 py-6 text-center">
                    <span className="flex size-16 items-center justify-center rounded-full bg-success/10 text-success-text">
                        <Check className="size-8" strokeWidth={2.6} />
                    </span>
                    <h3 className="text-xl font-bold">{t('Review saved')}</h3>
                    <p className="text-sm text-muted-foreground">
                        {t('Added to :product. Your team can see it now.', {
                            product: saved.product.name,
                        })}
                    </p>
                    <div className="mt-2 w-[min(260px,100%)] text-left">
                        <ReviewCard
                            review={saved}
                            onOpen={() => onView?.(saved)}
                        />
                    </div>
                </div>
                <footer className="flex flex-none flex-wrap items-center gap-2.5 border-t bg-card px-4 pt-3 pb-4 sm:px-5">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-[46px] flex-1 rounded-xl sm:flex-none"
                        onClick={() => onAnother(saved.product.id)}
                    >
                        <Plus />
                        {t('Add another')}
                    </Button>
                    <span className="hidden flex-1 sm:block" />
                    {onView && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-[46px] flex-1 rounded-xl sm:flex-none"
                            onClick={() => onView(saved)}
                        >
                            {t('View review')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        className="h-[46px] flex-1 rounded-xl px-6 font-bold sm:flex-none"
                        onClick={onClose}
                    >
                        {t('Done')}
                    </Button>
                </footer>
            </>
        );
    }

    // ------------------------------------- which product of the order?
    if (picking && order) {
        return (
            <>
                <div className="min-h-0 flex-1 overflow-y-auto bg-muted/40 px-4 py-[18px] sm:px-5">
                    <h3 className="text-base font-bold">
                        {t('Which product is this review about?')}
                    </h3>
                    <p className="mt-1 mb-3 text-xs text-muted-foreground">
                        {t(
                            'This order has :count products. A review belongs to one product.',
                            { count: products.length },
                        )}
                    </p>
                    <div className="grid gap-2.5">
                        {products.map((entry) => (
                            <button
                                key={entry.id}
                                type="button"
                                className="flex min-h-[72px] w-full items-center gap-3 rounded-xl border bg-card px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                                onClick={() => {
                                    setProductId(entry.id);
                                    setPicking(false);
                                }}
                            >
                                <ProductThumb
                                    src={entry.thumbnail}
                                    name={entry.name}
                                    className="size-[52px] rounded-[10px]"
                                />
                                <span className="min-w-0 flex-1">
                                    <b className="block truncate">
                                        {entry.name}
                                    </b>
                                    {entry.store && (
                                        <span className="text-xs text-muted-foreground">
                                            {entry.store}
                                        </span>
                                    )}
                                </span>
                                <ChevronRight
                                    className="size-[18px] text-muted-foreground"
                                    aria-hidden
                                />
                            </button>
                        ))}
                    </div>
                </div>
                <footer className="flex flex-none items-center gap-2.5 border-t bg-card px-4 pt-3 pb-4 sm:px-5">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
                        {[
                            order.reference ?? `#${order.id}`,
                            order.customer_name,
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-[46px] rounded-xl px-[18px]"
                        onClick={onClose}
                    >
                        {t('Cancel')}
                    </Button>
                </footer>
            </>
        );
    }

    // ------------------------------------------------------------- form
    const fileKind = kind === 'text' ? null : kind;
    const dropLabel =
        kind === 'voice'
            ? [t('Choose the voice message'), t('Choose from files')]
            : kind === 'video'
              ? [t('Choose the video'), t('Choose from gallery')]
              : [t('Choose screenshots'), t('Choose from gallery')];
    const dropHint =
        kind === 'voice'
            ? t(':formats · up to :size', {
                  formats: limitLabel('voice'),
                  size: formatFileSize(limits.voice.maxBytes),
              })
            : kind === 'video'
              ? t(':formats · 10 seconds max', { formats: limitLabel('video') })
              : t(':formats · up to :size each · add several for a long chat', {
                    formats: limitLabel('screenshot'),
                    size: formatFileSize(limits.screenshot.maxBytes),
                });

    const filled = [
        customer && t('Customer name'),
        city && t('Customer city'),
        note && t('Note'),
        transcript && kind !== 'text' && t('What the customer said'),
        consent && t('Ads'),
    ].filter(Boolean) as string[];

    const dropZone = (
        <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className={cn(
                'flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[14px] border-2 border-dashed border-primary/30 bg-card p-[22px] text-center text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                dragging && 'border-primary bg-primary/10',
            )}
        >
            <Upload className="size-[26px]" aria-hidden />
            <span className="text-[15px] font-bold">
                <span className="pointer-coarse:hidden">{dropLabel[0]}</span>
                <span className="hidden pointer-coarse:inline">
                    {dropLabel[1]}
                </span>
            </span>
            <span className="text-xs text-muted-foreground pointer-coarse:hidden">
                {t('or drop them here')}
            </span>
            <span className="text-xs text-muted-foreground">{dropHint}</span>
        </button>
    );

    return (
        <>
            <div
                className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto bg-muted/40 px-4 py-[18px] sm:px-5"
                onDragOver={(event) => {
                    if (fileKind && !saving) {
                        event.preventDefault();
                        setDragging(true);
                    }
                }}
                onDragLeave={(event) => {
                    if (
                        !event.currentTarget.contains(
                            event.relatedTarget as Node | null,
                        )
                    ) {
                        setDragging(false);
                    }
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    addFiles(event.dataTransfer.files);
                }}
            >
                {/* ---------------- product ---------------- */}
                <section>
                    <SectionTitle>{t('Product')}</SectionTitle>
                    {byStore && stores.length > 1 && (
                        <Select
                            value={storeId === null ? '' : String(storeId)}
                            disabled={saving}
                            onValueChange={(value) => {
                                const next = Number(value);

                                setStoreId(next);

                                // A product of the other store does not
                                // follow; one added by hand does.
                                if (
                                    product &&
                                    product.store_id != null &&
                                    product.store_id !== next
                                ) {
                                    setProductId(null);
                                }
                            }}
                        >
                            <SelectTrigger
                                aria-label={t('Store')}
                                className="mb-2 h-11! w-full rounded-[10px] bg-card"
                            >
                                <SelectValue
                                    placeholder={t('Choose a store')}
                                />
                            </SelectTrigger>
                            <SelectContent>
                                {stores.map((entry) => (
                                    <SelectItem
                                        key={entry.id}
                                        value={String(entry.id)}
                                    >
                                        {entry.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                disabled={
                                    saving || (byStore && storeId === null)
                                }
                                aria-expanded={pickerOpen}
                                className="flex min-h-[60px] w-full items-center gap-3 rounded-xl border bg-card px-3 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 aria-expanded:border-primary"
                            >
                                {product ? (
                                    <>
                                        <ProductThumb
                                            src={product.thumbnail}
                                            name={product.name}
                                            className="size-11 rounded-[10px]"
                                        />
                                        <span className="min-w-0 flex-1">
                                            <b className="block truncate">
                                                {product.name}
                                            </b>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                {[
                                                    product.store,
                                                    product.reviews_count !==
                                                    undefined
                                                        ? t(':count reviews', {
                                                              count: product.reviews_count,
                                                          })
                                                        : null,
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </span>
                                        </span>
                                        {choices.length > 1 && (
                                            <span className="font-bold text-primary">
                                                {t('Change')}
                                            </span>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <span className="flex-1 text-muted-foreground">
                                            {byStore && storeId === null
                                                ? t('Choose a store first')
                                                : t('Choose a product')}
                                        </span>
                                        <ChevronDown
                                            className="size-[18px] text-muted-foreground"
                                            aria-hidden
                                        />
                                    </>
                                )}
                            </button>
                        </PopoverTrigger>
                        <PopoverContent
                            align="start"
                            className="w-(--radix-popover-trigger-width) rounded-xl p-0"
                        >
                            <Command>
                                <CommandInput
                                    placeholder={t('Search a product')}
                                />
                                <CommandList className="max-h-[260px]">
                                    <CommandEmpty>
                                        {choices.length === 0
                                            ? t(
                                                  'This store has no products yet.',
                                              )
                                            : t('No product found.')}
                                    </CommandEmpty>
                                    <CommandGroup>
                                        {choices.map((entry) => (
                                            <CommandItem
                                                key={entry.id}
                                                value={`${entry.name} ${entry.store ?? ''} ${entry.id}`}
                                                className="min-h-[52px] gap-3"
                                                onSelect={() => {
                                                    setProductId(entry.id);
                                                    setPickerOpen(false);
                                                }}
                                            >
                                                <ProductThumb
                                                    src={entry.thumbnail}
                                                    name={entry.name}
                                                    className="size-9"
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <b className="block truncate font-semibold">
                                                        {entry.name}
                                                    </b>
                                                    {entry.store && (
                                                        <span className="block truncate text-xs text-muted-foreground">
                                                            {entry.store}
                                                        </span>
                                                    )}
                                                </span>
                                                {entry.reviews_count !==
                                                    undefined && (
                                                    <span className="text-xs text-muted-foreground tabular-nums">
                                                        {t(':count reviews', {
                                                            count: entry.reviews_count,
                                                        })}
                                                    </span>
                                                )}
                                                <Check
                                                    className={cn(
                                                        'size-4',
                                                        entry.id !==
                                                            productId &&
                                                            'opacity-0',
                                                    )}
                                                />
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                    {order && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Link2 className="size-3.5" aria-hidden />
                            {[
                                t('From order :order', {
                                    order: order.reference ?? `#${order.id}`,
                                }),
                                [order.customer_name, order.customer_city]
                                    .filter(Boolean)
                                    .join(', '),
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                    )}
                </section>

                {/* ---------------- kind ---------------- */}
                <section>
                    <SectionTitle>
                        {t('What did the customer send?')}
                    </SectionTitle>
                    <div
                        role="radiogroup"
                        aria-label={t('Kind')}
                        className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-4"
                    >
                        {REVIEW_KINDS.map((entry) => {
                            const Icon = KIND_ICONS[entry];

                            return (
                                <button
                                    key={entry}
                                    type="button"
                                    role="radio"
                                    aria-checked={kind === entry}
                                    disabled={saving}
                                    onClick={() => chooseKind(entry)}
                                    className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border bg-card text-[13px] font-semibold text-foreground/80 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 aria-checked:border-2 aria-checked:border-primary aria-checked:bg-primary/10 aria-checked:text-primary"
                                >
                                    <Icon className="size-[22px]" aria-hidden />
                                    {t(
                                        entry === 'voice'
                                            ? 'Voice'
                                            : KIND_LABELS[entry],
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* ---------------- content ---------------- */}
                {kind === 'text' ? (
                    <section>
                        <FieldLabel htmlFor="review-text">
                            {t("The customer's words")}
                        </FieldLabel>
                        <Textarea
                            id="review-text"
                            dir="auto"
                            rows={6}
                            value={text}
                            disabled={saving}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={t(
                                'Paste or type what the customer said…',
                            )}
                            className="min-h-[140px] rounded-[10px] bg-card"
                        />
                        <div className="mt-1 flex justify-between gap-3 text-xs text-muted-foreground">
                            <span>
                                {t(
                                    'Arabic and Darija show right-to-left automatically.',
                                )}
                            </span>
                            <span
                                className={cn(
                                    'flex-none tabular-nums',
                                    text.length > MAX_TEXT &&
                                        'font-bold text-destructive-text',
                                )}
                            >
                                {text.length} / 2 000
                            </span>
                        </div>
                    </section>
                ) : (
                    <section className="grid gap-2.5">
                        {saving ? (
                            good.map((entry) => (
                                <div
                                    key={entry.id}
                                    className="flex items-center gap-3 rounded-xl border bg-card p-2.5"
                                >
                                    <FileIcon kind={kind} url={entry.url} />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-semibold">
                                            {entry.file.name}
                                        </p>
                                        <p className="text-xs font-medium text-muted-foreground tabular-nums">
                                            {Math.round(progress * 100)}% ·{' '}
                                            {formatFileSize(entry.file.size)}
                                        </p>
                                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                            <div
                                                className="h-full bg-primary transition-[width] duration-150"
                                                style={{
                                                    width: `${Math.round(progress * 100)}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))
                        ) : good.length === 0 ? (
                            dropZone
                        ) : kind === 'screenshot' ? (
                            <>
                                <p className="text-[13px] font-medium text-foreground/80">
                                    {summary}
                                </p>
                                <div className="flex gap-2.5 overflow-x-auto pb-1">
                                    {good.map((entry) => (
                                        <div
                                            key={entry.id}
                                            className="relative w-24 flex-none"
                                        >
                                            <img
                                                src={entry.url}
                                                alt={entry.file.name}
                                                className="block h-[150px] w-24 rounded-[10px] border object-cover object-top"
                                            />
                                            <button
                                                type="button"
                                                aria-label={t('Remove :name', {
                                                    name: entry.file.name,
                                                })}
                                                onClick={() =>
                                                    removeFile(entry.id)
                                                }
                                                className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-black/65 text-white"
                                            >
                                                <X className="size-3.5" />
                                            </button>
                                            <p className="mt-1 truncate text-xs text-muted-foreground">
                                                {formatFileSize(
                                                    entry.file.size,
                                                )}
                                            </p>
                                        </div>
                                    ))}
                                    {good.length < MAX_SCREENSHOTS && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                fileInput.current?.click()
                                            }
                                            className="flex h-[150px] w-24 flex-none flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-dashed border-primary/30 bg-card font-bold text-primary"
                                        >
                                            <Plus className="size-[22px]" />
                                            {t('Add')}
                                        </button>
                                    )}
                                </div>
                            </>
                        ) : kind === 'voice' ? (
                            <div className="grid gap-3 rounded-xl border bg-card p-2.5">
                                <div className="flex items-center gap-3">
                                    <FileIcon kind="voice" />
                                    <FileFacts file={good[0]} />
                                    <RemoveButton
                                        onClick={() => removeFile(good[0].id)}
                                    />
                                </div>
                                <AudioPlayer
                                    src={good[0].url}
                                    duration={good[0].duration}
                                    className="border-0 bg-muted/60"
                                />
                            </div>
                        ) : (
                            <div className="flex items-start gap-3 rounded-xl border bg-card p-2.5">
                                <div className="aspect-[9/16] w-[120px] flex-none overflow-hidden rounded-[10px]">
                                    <VideoPlayer
                                        src={good[0].url}
                                        duration={good[0].duration}
                                    />
                                </div>
                                <FileFacts file={good[0]} />
                                <RemoveButton
                                    onClick={() => removeFile(good[0].id)}
                                />
                            </div>
                        )}

                        {!saving &&
                            refused.map((entry) => (
                                <div
                                    key={entry.id}
                                    role="alert"
                                    className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-2.5"
                                >
                                    <span className="flex size-[52px] flex-none items-center justify-center rounded-[10px] bg-destructive/10 text-destructive-text">
                                        <AlertTriangle className="size-[22px]" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-semibold">
                                            {entry.file.name}
                                        </p>
                                        <p className="text-xs font-medium text-destructive-text">
                                            {entry.error}
                                        </p>
                                    </div>
                                    <RemoveButton
                                        onClick={() => removeFile(entry.id)}
                                    />
                                </div>
                            ))}
                    </section>
                )}

                {failure && !saving && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[13px] text-destructive-text"
                    >
                        <AlertTriangle
                            className="mt-px size-4 flex-none"
                            aria-hidden
                        />
                        {failure}
                    </div>
                )}

                {/* ---------------- more details ---------------- */}
                <section>
                    <button
                        type="button"
                        aria-expanded={more}
                        onClick={() => setMore((value) => !value)}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border bg-card px-3.5 text-left font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <span className="min-w-0 truncate">
                            {t('More details')}{' '}
                            <span className="font-normal text-muted-foreground">
                                ·{' '}
                                {filled.length > 0
                                    ? filled.join(', ')
                                    : t('optional')}
                            </span>
                        </span>
                        {more ? (
                            <ChevronDown className="size-[18px] flex-none" />
                        ) : (
                            <ChevronRight className="size-[18px] flex-none" />
                        )}
                    </button>

                    {more && (
                        <fieldset
                            disabled={saving}
                            className="mt-3.5 grid gap-3.5"
                        >
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div>
                                    <FieldLabel htmlFor="review-customer">
                                        {t('Customer name')}
                                    </FieldLabel>
                                    <Input
                                        id="review-customer"
                                        dir="auto"
                                        value={customer}
                                        maxLength={255}
                                        onChange={(event) =>
                                            setCustomer(event.target.value)
                                        }
                                        className="h-11 rounded-[10px] bg-card"
                                    />
                                </div>
                                <div>
                                    <FieldLabel htmlFor="review-city">
                                        {t('Customer city')}
                                    </FieldLabel>
                                    <Input
                                        id="review-city"
                                        value={city}
                                        maxLength={255}
                                        onChange={(event) =>
                                            setCity(event.target.value)
                                        }
                                        className="h-11 rounded-[10px] bg-card"
                                    />
                                </div>
                            </div>
                            <div>
                                <FieldLabel htmlFor="review-source">
                                    {t('Source')}
                                </FieldLabel>
                                <Select
                                    value={source}
                                    onValueChange={(value) =>
                                        setSource(value as ReviewSource)
                                    }
                                >
                                    <SelectTrigger
                                        id="review-source"
                                        className="h-11! w-full rounded-[10px] bg-card"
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
                            </div>
                            {kind !== 'text' && (
                                <div>
                                    <FieldLabel htmlFor="review-transcript">
                                        {t('What the customer said')}{' '}
                                        <span className="font-normal text-muted-foreground">
                                            · {t('optional')}
                                        </span>
                                    </FieldLabel>
                                    <Textarea
                                        id="review-transcript"
                                        dir="auto"
                                        rows={3}
                                        value={transcript}
                                        maxLength={2000}
                                        onChange={(event) =>
                                            setTranscript(event.target.value)
                                        }
                                        placeholder={t(
                                            'A short summary or transcript',
                                        )}
                                        className="rounded-[10px] bg-card"
                                    />
                                </div>
                            )}
                            <div>
                                <FieldLabel htmlFor="review-note">
                                    {t('Note')}
                                </FieldLabel>
                                <Input
                                    id="review-note"
                                    value={note}
                                    maxLength={255}
                                    onChange={(event) =>
                                        setNote(event.target.value)
                                    }
                                    placeholder={t(
                                        'For your team, e.g. great for a video ad',
                                    )}
                                    className="h-11 rounded-[10px] bg-card"
                                />
                            </div>
                            <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card px-3.5 py-3">
                                <Checkbox
                                    className="mt-0.5 size-5"
                                    checked={consent}
                                    onCheckedChange={(value) =>
                                        setConsent(value === true)
                                    }
                                />
                                <span>
                                    <b className="block">
                                        {t(
                                            'The customer agreed to be used in ads',
                                        )}
                                    </b>
                                    <span className="text-xs text-muted-foreground">
                                        {t(
                                            'Reviews without this are marked "Not for ads".',
                                        )}
                                    </span>
                                </span>
                            </label>
                        </fieldset>
                    )}
                </section>
            </div>

            <footer className="flex flex-none flex-wrap items-center gap-2.5 border-t bg-card px-4 pt-3 pb-4 sm:px-5">
                <p
                    aria-live="polite"
                    className={cn(
                        'min-w-0 flex-[1_1_200px] text-[13px]',
                        refused.length > 0 && !ready
                            ? 'text-destructive-text'
                            : 'text-muted-foreground',
                    )}
                >
                    {summary}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    className="h-[46px] flex-1 rounded-xl px-[18px] sm:flex-none"
                    disabled={saving}
                    onClick={onClose}
                >
                    {t('Cancel')}
                </Button>
                <Button
                    type="button"
                    className="h-[46px] flex-[2] rounded-xl px-[22px] font-bold sm:flex-none"
                    disabled={!ready || saving}
                    onClick={save}
                >
                    {saving ? (
                        <>
                            <Loader2 className="animate-spin" />
                            {t('Uploading :percent%…', {
                                percent: Math.round(progress * 100),
                            })}
                        </>
                    ) : failure ? (
                        <>
                            <Upload />
                            {t('Retry')}
                        </>
                    ) : (
                        t('Save review')
                    )}
                </Button>
            </footer>

            <input
                ref={fileInput}
                type="file"
                hidden
                multiple={kind === 'screenshot'}
                accept={
                    fileKind
                        ? limits[fileKind].extensions
                              .map((ext) => `.${ext}`)
                              .join(',')
                        : undefined
                }
                onChange={(event) => {
                    if (event.target.files) {
                        addFiles(event.target.files);
                    }

                    event.target.value = '';
                }}
            />
        </>
    );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
    return (
        <h3 className="mb-2.5 text-xs font-bold tracking-[0.05em] text-muted-foreground uppercase">
            {children}
        </h3>
    );
}

function FieldLabel({
    htmlFor,
    children,
}: {
    htmlFor: string;
    children: React.ReactNode;
}) {
    return (
        <Label
            htmlFor={htmlFor}
            className="mb-1 block text-[13px] font-medium text-foreground/80"
        >
            {children}
        </Label>
    );
}

function FileIcon({ kind, url }: { kind: ReviewKind; url?: string }) {
    const Icon = KIND_ICONS[kind];

    return (
        <span className="flex size-[52px] flex-none items-center justify-center overflow-hidden rounded-[10px] bg-primary/10 text-primary">
            {kind === 'screenshot' && url ? (
                <img
                    src={url}
                    alt=""
                    className="size-full object-cover object-top"
                />
            ) : (
                <Icon className="size-[22px]" aria-hidden />
            )}
        </span>
    );
}

function FileFacts({ file }: { file: PickedFile }) {
    return (
        <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{file.file.name}</p>
            <p className="text-xs font-medium text-muted-foreground tabular-nums">
                {file.duration !== null &&
                    `${formatDuration(file.duration)} · `}
                {formatFileSize(file.file.size)}
            </p>
        </div>
    );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
    const { t } = useTranslation();

    return (
        <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-10 flex-none"
            aria-label={t('Remove')}
            onClick={onClick}
        >
            <X className="size-4" />
        </Button>
    );
}
