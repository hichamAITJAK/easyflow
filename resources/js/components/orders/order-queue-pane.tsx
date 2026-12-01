import { router } from '@inertiajs/react';
import {
    Ban,
    Check,
    ChevronDown,
    ChevronLeft,
    Clock,
    Copy,
    Loader2,
    MessageCircleHeart,
    MoreHorizontal,
    Pencil,
    Phone,
    RotateCcw,
    ShieldBan,
    Truck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    updateDetails,
    updateStatus,
} from '@/actions/App/Http/Controllers/Orders/OrderController';
import { WhatsAppIcon } from '@/components/icons/whatsapp-icon';
import { BlacklistOrderDialog } from '@/components/orders/blacklist-order-dialog';
import { CancelOrderDialog } from '@/components/orders/cancel-order-dialog';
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { formatDateTime } from '@/lib/format';
import { FulfillmentApiError, request } from '@/lib/fulfillment-api';
import {
    confirmationStatusLabels,
    deliveryStatusLabels,
    orderSourceLabel,
    statusEventLabel,
} from '@/lib/order-status';
import { formatMoroccoPhoneForWhatsApp } from '@/lib/phone';
import { cn } from '@/lib/utils';
import type { Order, OrderConfirmationStatus } from '@/types';

/** One key per outcome, printed on its button so the two cannot drift. */
const STATUS_KEYS: Partial<Record<OrderConfirmationStatus, string>> = {
    confirmed: '1',
    no_answer: '2',
    callback: '3',
    cancelled: '4',
    busy: '5',
    voicemail: '6',
    whatsapp_sent: '7',
    confirmed_followup: '8',
    fake: '9',
};

const STATUS_BY_KEY = Object.fromEntries(
    Object.entries(STATUS_KEYS).map(([status, key]) => [key, status]),
) as Record<string, OrderConfirmationStatus>;

/** The calls that reached nobody. */
const NOT_REACHED: OrderConfirmationStatus[] = [
    'no_answer',
    'busy',
    'voicemail',
    'whatsapp_sent',
];

/** Statuses that keep a time to ring again. */
const TIMED: OrderConfirmationStatus[] = ['callback', 'confirmed_followup'];

/** Still waiting on the agent: the "waiting since" badge shows for these. */
const AWAITING: OrderConfirmationStatus[] = [
    'new',
    'assigned',
    'callback',
    ...NOT_REACHED,
];

type DetailsPatch = Partial<{
    notes: string | null;
    customer_address: string;
    customer_city: string | null;
    customer_phone_secondary: string | null;
    preferred_delivery_time: string | null;
    parcel_note: string | null;
    parcel_nature: string | null;
    parcel_open: boolean;
    parcel_fragile: boolean;
    parcel_replace: boolean;
}>;

const money = (value: string | number | null | undefined) =>
    Number(value ?? 0).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

/** A time on a coming day, as the ISO string the server stores. */
function at(daysAhead: number, hour: number): string {
    const date = new Date();
    date.setDate(date.getDate() + daysAhead);
    date.setHours(hour, 0, 0, 0);

    return date.toISOString();
}

const CALLBACK_CHOICES: { label: string; when: () => string }[] = [
    {
        label: 'In 1 hour',
        when: () => new Date(Date.now() + 3_600_000).toISOString(),
    },
    { label: 'Tonight 19:00', when: () => at(0, 19) },
    { label: 'Tomorrow morning', when: () => at(1, 10) },
    { label: 'Tomorrow evening', when: () => at(1, 19) },
];

const FOLLOWUP_CHOICES: { label: string; when: () => string }[] = [
    { label: 'Tomorrow', when: () => at(1, 10) },
    { label: 'In 2 days', when: () => at(2, 10) },
    { label: 'Next week', when: () => at(7, 10) },
];

type PaneProps = {
    order: Order | null;
    loading: boolean;
    /** Set when the detail fetch failed — shown instead of a silent stale/skeleton hang. */
    error?: boolean;
    /** Shown only below the responsive breakpoint, to return to the card list. */
    onBack?: () => void;
    onRetry?: () => void;
    onStatusChanged?: () => void;
    onCreateShipment?: (order: Order) => void;
    /** Not shown once the order has shipped — same edit lock the backend enforces. */
    onEdit?: (order: Order) => void;
    /** Lists every order from this phone. */
    onShowSamePhone?: (order: Order) => void;
    /** Save what the customer sent about a product of this order. */
    onAddReview?: (order: Order) => void;
};

/**
 * The confirmation agent's working screen for one order (PRD: "the
 * confirmation queue is the product's core daily tool — optimize for
 * speed and minimal round trips"). It follows the call itself: ring the
 * customer, check the order with them, record what happened.
 */
export function OrderQueuePane({
    order,
    loading,
    error,
    onRetry,
    ...rest
}: PaneProps) {
    const { t } = useTranslation();

    if (error && !order) {
        return (
            <Empty className="h-full border-none" role="alert">
                <EmptyTitle>{t("Couldn't load this order")}</EmptyTitle>
                <EmptyDescription>
                    {t(
                        "The order wasn't changed — this is a connection problem.",
                    )}
                </EmptyDescription>
                {onRetry && (
                    <Button type="button" variant="outline" onClick={onRetry}>
                        <RotateCcw className="size-4" />
                        {t('Retry')}
                    </Button>
                )}
            </Empty>
        );
    }

    if (loading || !order) {
        return (
            <div
                className="space-y-4 p-6"
                role="status"
                aria-busy="true"
                aria-label={t('Loading order')}
            >
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-32 w-full" />
            </div>
        );
    }

    // Keyed by order: the checklist, the drafts and an open time picker
    // all belong to one call and must not follow the agent to the next.
    return <PaneBody key={order.id} order={order} {...rest} />;
}

function PaneBody({
    order,
    onBack,
    onStatusChanged,
    onCreateShipment,
    onEdit,
    onShowSamePhone,
    onAddReview,
}: Omit<PaneProps, 'order' | 'loading' | 'error' | 'onRetry'> & {
    order: Order;
}) {
    const { t } = useTranslation();

    const [pendingStatus, setPendingStatus] =
        useState<OrderConfirmationStatus | null>(null);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [blacklistOpen, setBlacklistOpen] = useState(false);
    const [fakeOpen, setFakeOpen] = useState(false);
    /** The time picker open under the result bar, if any. */
    const [timing, setTiming] = useState<OrderConfirmationStatus | null>(null);
    const [openedAt] = useState(() => Date.now());
    const updating = pendingStatus !== null;

    // A delivered order is closed to confirmation agents (this pane is
    // theirs alone; the server refuses the change too).
    const locked = order.delivery_status === 'delivered';
    // Once a parcel exists, the outcome of the call is settled.
    const shipped =
        order.courier_tracking_number !== null ||
        order.delivery_status !== null ||
        order.confirmation_status === 'submitted_to_courier';
    const status = order.confirmation_status;

    /** Scopes the keyboard shortcuts to this pane — see the listener below. */
    const paneRef = useRef<HTMLDivElement>(null);
    /** Dialled by `C` and opened by `W`, so both go through real anchors. */
    const callLinkRef = useRef<HTMLAnchorElement>(null);
    const whatsappLinkRef = useRef<HTMLAnchorElement>(null);

    const digits = order.customer_phone?.replace(/[^\d+]/g, '');
    const whatsappNumber = order.customer_phone
        ? formatMoroccoPhoneForWhatsApp(order.customer_phone)
        : null;

    const applyStatus = (
        value: OrderConfirmationStatus,
        callbackAt?: string | null,
    ) => {
        if (locked || shipped || updating) {
            return;
        }

        setPendingStatus(value);
        setTiming(null);
        router.patch(
            updateStatus.url(order.id),
            {
                confirmation_status: value,
                ...(TIMED.includes(value)
                    ? { callback_at: callbackAt ?? null }
                    : {}),
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    // Names the order, not just the status: an agent moving
                    // fast is already on the next customer when this lands.
                    toast.success(
                        `${t(confirmationStatusLabels[value])} · ${order.customer_name ?? order.reference ?? `#${order.id}`}`,
                    );
                },
                onError: () => {
                    toast.error(
                        t('Couldn\'t save ":status"', {
                            status: t(confirmationStatusLabels[value]),
                        }),
                        {
                            description: t(
                                'The order is unchanged. Check your connection and try again.',
                            ),
                            action: {
                                label: t('Retry'),
                                onClick: () => applyStatus(value, callbackAt),
                            },
                        },
                    );
                },
                onFinish: () => {
                    setPendingStatus(null);
                    onStatusChanged?.();
                },
            },
        );
    };

    const chooseStatus = (value: OrderConfirmationStatus) => {
        if (locked || shipped || updating) {
            return;
        }

        if (value === 'cancelled') {
            setCancelOpen(true);

            return;
        }

        // `fake` accuses a real person of a prank order and feeds blacklist
        // and stats logic, so it asks first.
        if (value === 'fake') {
            setFakeOpen(true);

            return;
        }

        // These two ask when to ring again; choosing one again changes
        // the time.
        if (TIMED.includes(value)) {
            setTiming((current) => (current === value ? null : value));

            return;
        }

        if (value !== status) {
            applyStatus(value);
        }
    };

    // Keyboard shortcuts for every outcome, Call and WhatsApp.
    //
    // A bare digit writes an audited status (`confirmed` fires
    // OrderConfirmed and the commission), so the listener is narrow:
    // only while this pane owns focus, never from a text field or a
    // dialog, never with a modifier held. The pane is keyed by order, so
    // a key can never land on a different order than the one on screen.
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) {
                return;
            }

            const target = event.target as HTMLElement | null;
            const root = paneRef.current;

            if (
                root &&
                target &&
                target !== document.body &&
                !root.contains(target)
            ) {
                return;
            }

            if (
                target?.closest(
                    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
                )
            ) {
                return;
            }

            if (event.key === 'Escape') {
                setTiming(null);

                return;
            }

            const shortcut = STATUS_BY_KEY[event.key];

            if (shortcut) {
                event.preventDefault();
                chooseStatus(shortcut);

                return;
            }

            const key = event.key.toLowerCase();

            // Click the real anchors rather than assigning
            // `window.location.href`: a `tel:` navigation with no
            // registered handler can blank or unload the SPA.
            if (key === 'c') {
                event.preventDefault();
                callLinkRef.current?.click();
            } else if (key === 'w') {
                event.preventDefault();
                whatsappLinkRef.current?.click();
            }
        };

        window.addEventListener('keydown', handleKeyDown);

        return () => window.removeEventListener('keydown', handleKeyDown);
    });

    const saveDetails = async (patch: DetailsPatch): Promise<boolean> => {
        try {
            await request(updateDetails.url(order.id), patch);
            toast.success(t('Saved'));
            onStatusChanged?.();

            return true;
        } catch (failure) {
            toast.error(
                failure instanceof FulfillmentApiError && failure.status === 422
                    ? failure.message
                    : t('Could not save. Try again.'),
            );

            return false;
        }
    };

    const copyPhone = () => {
        navigator.clipboard
            ?.writeText(order.customer_phone ?? '')
            .then(() => toast.success(t('Phone number copied')))
            .catch(() => toast.error(t("Couldn't copy the number")));
    };

    const waitingHours = Math.floor(
        (openedAt - new Date(order.created_at).getTime()) / 3_600_000,
    );
    const waiting =
        AWAITING.includes(status) && !shipped
            ? waitingHours >= 24
                ? t('Waiting :count d', {
                      count: Math.floor(waitingHours / 24),
                  })
                : waitingHours >= 1
                  ? t('Waiting :count h', { count: waitingHours })
                  : null
            : null;

    const source =
        order.store?.platform?.name ??
        t(orderSourceLabel(order.source_platform));
    const storeOrder = order.external_order_id
        ? String(order.external_order_id).split('/').pop()
        : null;

    const items = order.items ?? [];
    const itemsTotal = items.reduce(
        (sum, item) => sum + Number(item.unit_price) * item.quantity,
        0,
    );
    const upsell = Number(order.upsell_amount ?? 0);
    const events = order.status_events ?? [];
    const tracking = [...(order.courier_tracking_events ?? [])].reverse();
    const attempts = order.call_attempts;
    const history = order.customer_history;
    const courierName =
        order.delivery_account?.courier?.name ??
        (order.delivery_guy
            ? t('Own delivery · :name', { name: order.delivery_guy.name })
            : null);

    return (
        <div ref={paneRef} className="@container flex h-full flex-col">
            {/* ============ header ============ */}
            <header className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3">
                {onBack && (
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-10 shrink-0 rounded-[10px] lg:hidden"
                        aria-label={t('Back to queue')}
                        onClick={onBack}
                    >
                        <ChevronLeft />
                    </Button>
                )}
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2
                            className="truncate text-xl leading-tight font-bold"
                            title={order.customer_name ?? undefined}
                        >
                            {order.customer_name ?? t('Unnamed customer')}
                        </h2>
                        <Tag className="border font-medium text-foreground/80">
                            {source}
                        </Tag>
                        {order.is_test && (
                            <Tag className="bg-muted text-muted-foreground">
                                {t('Test')}
                            </Tag>
                        )}
                        {order.is_duplicate_flagged && (
                            <button
                                type="button"
                                className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-text hover:bg-warning/25"
                                onClick={() => onShowSamePhone?.(order)}
                            >
                                {t('Duplicate')}
                            </button>
                        )}
                        {order.is_blacklist_flagged && (
                            <Tag className="inline-flex items-center gap-1 bg-destructive/15 font-bold text-destructive-text">
                                <Ban className="size-3" aria-hidden />
                                {t('Blacklisted')}
                            </Tag>
                        )}
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                        <span className="font-mono">
                            {order.reference ?? `#${order.id}`}
                        </span>
                        {order.store?.name && (
                            <>
                                {' · '}
                                {t('Store')}{' '}
                                <strong className="font-semibold text-foreground">
                                    {order.store.name}
                                </strong>
                            </>
                        )}
                        {' · '}
                        {t('Ordered')}{' '}
                        {formatDateTime(order.ordered_at ?? order.created_at)}
                    </p>
                </div>

                {waiting && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1.5 text-[13px] font-semibold text-warning-text">
                        <Clock className="size-3.5" aria-hidden />
                        {waiting}
                    </span>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-[13px] font-semibold text-primary">
                    {t(confirmationStatusLabels[status])}
                </span>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-10 shrink-0 rounded-[10px]"
                            aria-label={t('More actions')}
                        >
                            <MoreHorizontal />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                        {onEdit && order.delivery_status === null && (
                            <DropdownMenuItem onSelect={() => onEdit(order)}>
                                <Pencil />
                                {t('Edit order')}
                            </DropdownMenuItem>
                        )}
                        {order.customer_phone && (
                            <DropdownMenuItem onSelect={copyPhone}>
                                <Copy />
                                {t('Copy phone number')}
                            </DropdownMenuItem>
                        )}
                        {onAddReview &&
                            items.some((item) => item.product_id !== null) && (
                                <DropdownMenuItem
                                    onSelect={() => onAddReview(order)}
                                >
                                    <MessageCircleHeart />
                                    {t('Add review')}
                                </DropdownMenuItem>
                            )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            disabled={
                                updating || locked || status === 'cancelled'
                            }
                            onSelect={() => setCancelOpen(true)}
                        >
                            <Ban />
                            {t('Cancel order')}
                        </DropdownMenuItem>
                        {/* Hidden for test orders, which the controller
                            rejects (UC-25): a test order is not a real
                            client. */}
                        {!order.is_test && order.customer_phone && (
                            <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setBlacklistOpen(true)}
                            >
                                <ShieldBan />
                                {t('Blacklist client')}
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </header>

            {/* ============ content ============ */}
            <div className="min-h-0 flex-1 overflow-y-auto bg-muted/40 p-3 @2xl:p-5">
                <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @4xl:gap-5">
                    {/* -------- the call -------- */}
                    <div className="grid min-w-0 gap-4 @4xl:gap-5">
                        <section className="rounded-2xl border bg-card p-4 @2xl:p-5">
                            <StepTitle step={1}>
                                {t('Call the customer')}
                            </StepTitle>
                            <div className="flex flex-wrap items-center gap-4">
                                <div className="flex-[1_1_220px]">
                                    <p className="text-[13px] text-muted-foreground">
                                        {t('Phone')}
                                    </p>
                                    {order.customer_phone ? (
                                        <div className="flex items-center gap-1">
                                            <span className="text-[26px] leading-tight font-bold tracking-wide tabular-nums">
                                                {order.customer_phone}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="size-9 text-muted-foreground"
                                                aria-label={t('Copy phone')}
                                                onClick={copyPhone}
                                            >
                                                <Copy className="size-4" />
                                            </Button>
                                        </div>
                                    ) : (
                                        <p className="text-base font-semibold text-muted-foreground">
                                            {t('No phone on file')}
                                        </p>
                                    )}
                                    {order.customer_phone_secondary && (
                                        <p className="text-[13px] text-muted-foreground tabular-nums">
                                            {t('Second phone')}{' '}
                                            <a
                                                href={`tel:${order.customer_phone_secondary.replace(/[^\d+]/g, '')}`}
                                                className="font-semibold text-foreground hover:underline"
                                            >
                                                {order.customer_phone_secondary}
                                            </a>
                                        </p>
                                    )}
                                </div>
                                <div className="flex flex-[1_1_280px] gap-2.5">
                                    {/* Tinted, not filled: WhatsApp carries
                                        a real brand colour, and a second
                                        saturated block beside it would
                                        outweigh the result buttons. */}
                                    {digits ? (
                                        <Button
                                            asChild
                                            variant="outline"
                                            className="h-[52px] flex-1 rounded-xl border-info/30 bg-info/10 text-[15px] font-semibold text-info-text hover:bg-info/15 hover:text-info-text"
                                        >
                                            <a
                                                ref={callLinkRef}
                                                href={`tel:${digits}`}
                                            >
                                                <Phone className="size-[17px]" />
                                                {t('Call')}
                                                <Kbd aria-hidden>C</Kbd>
                                            </a>
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-[52px] flex-1 rounded-xl"
                                            disabled
                                        >
                                            <Phone className="size-[17px]" />
                                            {t('Call')}
                                        </Button>
                                    )}
                                    {/* Dark ink on the brand green: white
                                        on #25D366 is only 1.98:1. */}
                                    {whatsappNumber ? (
                                        <Button
                                            asChild
                                            className="h-[52px] flex-1 rounded-xl bg-[#25D366] text-[15px] font-semibold text-neutral-950 hover:bg-[#1EBE5A] focus-visible:ring-[#25D366]/40"
                                        >
                                            <a
                                                ref={whatsappLinkRef}
                                                href={`https://wa.me/${whatsappNumber}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                <WhatsAppIcon />
                                                {t('WhatsApp')}
                                                <Kbd
                                                    aria-hidden
                                                    className="bg-black/10 text-neutral-950"
                                                >
                                                    W
                                                </Kbd>
                                            </a>
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-[52px] flex-1 rounded-xl"
                                            disabled
                                        >
                                            <WhatsAppIcon />
                                            {t('WhatsApp')}
                                        </Button>
                                    )}
                                </div>
                            </div>

                            <div className="mt-4 grid gap-3 @lg:grid-cols-2">
                                <div className="rounded-xl border bg-muted/40 p-3.5">
                                    <p className="text-xs font-medium text-muted-foreground">
                                        {t('Call attempts')}
                                    </p>
                                    <p className="mt-0.5 text-[22px] leading-tight font-bold tabular-nums">
                                        {attempts?.count ?? 0}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {attempts?.last_status
                                            ? `${t('Last:')} ${t(statusEventLabel(attempts.last_status))}${
                                                  attempts.last_at
                                                      ? ` · ${formatDateTime(attempts.last_at)}`
                                                      : ''
                                              }`
                                            : t('Not called yet')}
                                    </p>
                                    {order.callback_at && (
                                        <p className="mt-1 text-xs font-semibold text-warning-text">
                                            {t('Call back:')}{' '}
                                            {formatDateTime(order.callback_at)}
                                        </p>
                                    )}
                                </div>
                                <div className="rounded-xl border bg-muted/40 p-3.5">
                                    <div className="flex items-baseline justify-between gap-2">
                                        <p className="text-xs font-medium text-muted-foreground">
                                            {t('Customer history')}
                                        </p>
                                        {history &&
                                            history.total > 0 &&
                                            onShowSamePhone && (
                                                <button
                                                    type="button"
                                                    className="text-xs font-semibold text-primary hover:underline"
                                                    onClick={() =>
                                                        onShowSamePhone(order)
                                                    }
                                                >
                                                    {t('See :count orders', {
                                                        count: history.total,
                                                    })}
                                                </button>
                                            )}
                                    </div>
                                    {history && history.total > 0 ? (
                                        <>
                                            <div
                                                className="my-2.5 flex h-2 gap-[3px]"
                                                aria-hidden
                                            >
                                                {(
                                                    [
                                                        [
                                                            history.delivered,
                                                            'bg-success',
                                                        ],
                                                        [
                                                            history.refused,
                                                            'bg-destructive',
                                                        ],
                                                        [
                                                            history.cancelled,
                                                            'bg-muted-foreground/50',
                                                        ],
                                                        [
                                                            history.open,
                                                            'bg-info/60',
                                                        ],
                                                    ] as const
                                                )
                                                    .filter(
                                                        ([count]) => count > 0,
                                                    )
                                                    .map(([count, tone]) => (
                                                        <span
                                                            key={tone}
                                                            className={cn(
                                                                'rounded',
                                                                tone,
                                                            )}
                                                            style={{
                                                                flex: count,
                                                            }}
                                                        />
                                                    ))}
                                            </div>
                                            <p className="text-xs text-foreground/80">
                                                <strong className="text-success-text">
                                                    {t(':count delivered', {
                                                        count: history.delivered,
                                                    })}
                                                </strong>
                                                {' · '}
                                                <strong className="text-destructive-text">
                                                    {t(':count refused', {
                                                        count: history.refused,
                                                    })}
                                                </strong>
                                                {history.cancelled > 0 &&
                                                    ` · ${t(':count cancelled', { count: history.cancelled })}`}
                                                {' · '}
                                                {t(':count open', {
                                                    count: history.open,
                                                })}
                                            </p>
                                        </>
                                    ) : (
                                        <p className="mt-2 text-[13px] font-semibold">
                                            {t('First order from this number')}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </section>

                        <CheckWithCustomer
                            order={order}
                            disabled={shipped}
                            onSave={saveDetails}
                        />
                    </div>

                    {/* -------- the order -------- */}
                    <div className="grid min-w-0 gap-4 @4xl:gap-5">
                        <section className="overflow-hidden rounded-2xl border bg-card">
                            <div className="flex items-center justify-between gap-3 border-b px-4 py-3.5 @2xl:px-5">
                                <span className="text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                                    {t('Order')}
                                </span>
                                {storeOrder && (
                                    <span className="truncate text-xs text-muted-foreground">
                                        {t('Store order')} #{storeOrder}
                                    </span>
                                )}
                                {onEdit && order.delivery_status === null && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="-my-1.5 text-primary hover:text-primary"
                                        onClick={() => onEdit(order)}
                                    >
                                        <Pencil />
                                        {t('Edit')}
                                    </Button>
                                )}
                            </div>

                            {items.length === 0 ? (
                                <p className="px-5 py-4 text-[13px] text-muted-foreground">
                                    {t('No products on this order.')}
                                </p>
                            ) : (
                                <ul>
                                    {items.map((item) => {
                                        const stock =
                                            item.variant?.inventory_quantity ??
                                            item.product?.inventory_quantity ??
                                            null;

                                        return (
                                            <li
                                                key={item.id}
                                                className="flex items-start gap-3.5 border-b px-4 py-4 last:border-0 @2xl:px-5"
                                            >
                                                <Avatar className="size-16 flex-none rounded-xl border">
                                                    <AvatarImage
                                                        src={
                                                            item.product
                                                                ?.thumbnail ??
                                                            undefined
                                                        }
                                                        alt=""
                                                        className="object-cover"
                                                    />
                                                    <AvatarFallback className="rounded-xl bg-primary/10 text-sm text-primary">
                                                        {item.product_name_snapshot
                                                            .slice(0, 2)
                                                            .toUpperCase()}
                                                    </AvatarFallback>
                                                </Avatar>
                                                <div className="min-w-0 flex-1">
                                                    <p
                                                        className="text-[15px] leading-snug font-semibold"
                                                        dir="auto"
                                                    >
                                                        {
                                                            item.product_name_snapshot
                                                        }
                                                    </p>
                                                    {(item.variant
                                                        ?.option_values
                                                        ?.length ?? 0) > 0 && (
                                                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                            {item.variant?.option_values?.map(
                                                                (value) => (
                                                                    <span
                                                                        key={
                                                                            value.id
                                                                        }
                                                                        dir="auto"
                                                                        className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[13px] font-semibold text-primary"
                                                                    >
                                                                        {value
                                                                            .option
                                                                            ?.name
                                                                            ? `${value.option.name}: ${value.value}`
                                                                            : value.value}
                                                                    </span>
                                                                ),
                                                            )}
                                                        </div>
                                                    )}
                                                    <p className="mt-1.5 text-xs text-muted-foreground">
                                                        {item.sku_snapshot &&
                                                            `${t('SKU')} ${item.sku_snapshot}`}
                                                        {item.sku_snapshot &&
                                                            stock !== null &&
                                                            ' · '}
                                                        {stock !== null && (
                                                            <strong
                                                                className={
                                                                    stock >=
                                                                    item.quantity
                                                                        ? 'text-success-text'
                                                                        : 'text-destructive-text'
                                                                }
                                                            >
                                                                {stock > 0
                                                                    ? t(
                                                                          ':count in stock',
                                                                          {
                                                                              count: stock,
                                                                          },
                                                                      )
                                                                    : t(
                                                                          'Out of stock',
                                                                      )}
                                                            </strong>
                                                        )}
                                                    </p>
                                                </div>
                                                <div className="text-right">
                                                    <p className="text-base font-bold tabular-nums">
                                                        × {item.quantity}
                                                    </p>
                                                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                                        {t(':price each', {
                                                            price: money(
                                                                item.unit_price,
                                                            ),
                                                        })}
                                                    </p>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}

                            <dl className="grid gap-1.5 border-t bg-muted/40 px-4 py-3.5 text-muted-foreground @2xl:px-5">
                                <div className="flex justify-between">
                                    <dt>{t('Products')}</dt>
                                    <dd className="tabular-nums">
                                        {money(itemsTotal)} MAD
                                    </dd>
                                </div>
                                {upsell !== 0 && (
                                    <div className="flex justify-between">
                                        <dt>{t('Upsell')}</dt>
                                        <dd className="tabular-nums">
                                            {upsell > 0 ? '+' : ''}
                                            {money(upsell)} MAD
                                        </dd>
                                    </div>
                                )}
                            </dl>
                            <div className="flex items-baseline justify-between gap-3 bg-primary px-4 py-4 text-primary-foreground @2xl:px-5">
                                <span className="font-semibold">
                                    {t('Total to collect')}
                                </span>
                                <span className="text-[28px] leading-none font-bold tabular-nums">
                                    {money(order.total_amount)}{' '}
                                    <small className="text-sm font-medium opacity-80">
                                        MAD
                                    </small>
                                </span>
                            </div>
                        </section>

                        <ParcelOptions
                            order={order}
                            disabled={shipped}
                            onSave={saveDetails}
                        />

                        <section className="rounded-2xl border bg-card">
                            <Tabs defaultValue="notes" className="gap-0">
                                <TabsList
                                    variant="line"
                                    className="h-11 w-full justify-start gap-1 border-b px-3"
                                >
                                    <TabsTrigger value="notes" className="h-11">
                                        {t('Notes')}
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value="history"
                                        className="h-11"
                                    >
                                        {t('History')} · {events.length}
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value="courier"
                                        className="h-11"
                                    >
                                        {t('Courier')}
                                    </TabsTrigger>
                                </TabsList>
                                <TabsContent value="notes" className="p-4">
                                    <SavedField
                                        multiline
                                        aria-label={t('Order notes')}
                                        value={order.notes ?? ''}
                                        maxLength={2000}
                                        placeholder={t(
                                            'What did the customer say? e.g. call back after 6 pm, near the mosque…',
                                        )}
                                        onSave={(notes) =>
                                            saveDetails({
                                                notes: notes || null,
                                            })
                                        }
                                    />
                                </TabsContent>
                                <TabsContent value="history" className="p-4">
                                    {events.length === 0 ? (
                                        <p className="text-center text-[13px] text-muted-foreground">
                                            {t('No status change yet.')}
                                        </p>
                                    ) : (
                                        <ol className="grid gap-3.5">
                                            {events.map((event) => (
                                                <li
                                                    key={event.id}
                                                    className="flex gap-3"
                                                >
                                                    <span
                                                        aria-hidden
                                                        className="mt-[5px] size-2.5 flex-none rounded-full bg-primary"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="font-semibold">
                                                            {event.from_status
                                                                ? `${t(statusEventLabel(event.from_status))} → `
                                                                : ''}
                                                            {t(
                                                                statusEventLabel(
                                                                    event.to_status,
                                                                ),
                                                            )}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            {event
                                                                .changed_by_user
                                                                ?.name
                                                                ? t(
                                                                      'by :name',
                                                                      {
                                                                          name: event
                                                                              .changed_by_user
                                                                              .name,
                                                                      },
                                                                  )
                                                                : t(
                                                                      'by the system',
                                                                  )}
                                                            {event.note &&
                                                                ` · ${event.note}`}
                                                        </p>
                                                    </div>
                                                    {event.created_at && (
                                                        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                            {formatDateTime(
                                                                event.created_at,
                                                            )}
                                                        </span>
                                                    )}
                                                </li>
                                            ))}
                                        </ol>
                                    )}
                                </TabsContent>
                                <TabsContent value="courier" className="p-4">
                                    {!shipped ? (
                                        <p className="text-center text-[13px] text-muted-foreground">
                                            {t(
                                                'Not shipped yet. Courier steps show here after shipping.',
                                            )}
                                        </p>
                                    ) : (
                                        <div className="grid gap-3">
                                            <dl className="grid gap-1.5 text-[13px]">
                                                {courierName && (
                                                    <Fact label={t('Courier')}>
                                                        {courierName}
                                                    </Fact>
                                                )}
                                                {order.courier_tracking_number && (
                                                    <Fact label={t('Tracking')}>
                                                        <span className="font-mono">
                                                            {
                                                                order.courier_tracking_number
                                                            }
                                                        </span>
                                                    </Fact>
                                                )}
                                                {order.delivery_status && (
                                                    <Fact label={t('Status')}>
                                                        {t(
                                                            deliveryStatusLabels[
                                                                order
                                                                    .delivery_status
                                                            ],
                                                        )}
                                                    </Fact>
                                                )}
                                                {order.delivery_driver_name && (
                                                    <Fact label={t('Driver')}>
                                                        {
                                                            order.delivery_driver_name
                                                        }
                                                        {order.delivery_driver_phone && (
                                                            <>
                                                                {' · '}
                                                                <a
                                                                    href={`tel:${order.delivery_driver_phone.replace(/[^\d+]/g, '')}`}
                                                                    className="font-semibold text-primary hover:underline"
                                                                >
                                                                    {
                                                                        order.delivery_driver_phone
                                                                    }
                                                                </a>
                                                            </>
                                                        )}
                                                    </Fact>
                                                )}
                                            </dl>
                                            {tracking.length > 0 && (
                                                <ol className="grid gap-2.5 border-t pt-3">
                                                    {tracking.map((step) => (
                                                        <li
                                                            key={step.id}
                                                            className="flex gap-3 text-[13px]"
                                                        >
                                                            <span
                                                                aria-hidden
                                                                className="mt-[5px] size-2 flex-none rounded-full bg-muted-foreground/50"
                                                            />
                                                            <span className="min-w-0 flex-1">
                                                                {step.status}
                                                            </span>
                                                            {step.happened_at && (
                                                                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                                    {formatDateTime(
                                                                        step.happened_at,
                                                                    )}
                                                                </span>
                                                            )}
                                                        </li>
                                                    ))}
                                                </ol>
                                            )}
                                        </div>
                                    )}
                                </TabsContent>
                            </Tabs>
                        </section>
                    </div>
                </div>
            </div>

            {/* ============ result of the call ============ */}
            <div className="flex-none border-t bg-card shadow-[0_-8px_24px_rgb(28_25_23/0.06)]">
                {timing && (
                    <TimeDrawer
                        key={timing}
                        status={timing}
                        current={order.callback_at ?? null}
                        saving={updating}
                        onSave={(when) => applyStatus(timing, when)}
                        onClose={() => setTiming(null)}
                    />
                )}

                {locked || shipped ? (
                    <p className="flex items-center gap-2.5 px-4 py-4 text-[13px] text-muted-foreground @2xl:px-5">
                        <Truck className="size-4 flex-none" aria-hidden />
                        {locked
                            ? t('Delivered orders are closed to changes.')
                            : t(
                                  'This order is shipped. Follow it in the Courier tab.',
                              )}
                    </p>
                ) : (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5 @2xl:px-5">
                        <div className="flex-[0_0_auto] @5xl:w-[200px]">
                            <div className="flex items-center gap-2.5">
                                <StepDot>3</StepDot>
                                <span className="font-bold">
                                    {t('Result of the call')}
                                </span>
                            </div>
                            <p className="mt-1 ml-[38px] hidden text-xs text-muted-foreground @5xl:block">
                                {t('Pick what happened. One tap saves it.')}
                            </p>
                        </div>
                        <div className="grid min-w-0 flex-[1_1_520px] gap-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <RowName className="text-warning-text">
                                    {t('Not reached')}
                                </RowName>
                                {NOT_REACHED.map((value) => (
                                    <OutcomeButton
                                        key={value}
                                        status={value}
                                        current={status}
                                        pending={pendingStatus}
                                        disabled={updating}
                                        tone="amber"
                                        onChoose={chooseStatus}
                                    />
                                ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <RowName className="text-primary">
                                    {t('Answered')}
                                </RowName>
                                <OutcomeButton
                                    status="cancelled"
                                    current={status}
                                    pending={pendingStatus}
                                    disabled={updating}
                                    tone="red"
                                    onChoose={chooseStatus}
                                />
                                <OutcomeButton
                                    status="fake"
                                    current={status}
                                    pending={pendingStatus}
                                    disabled={updating}
                                    tone="red"
                                    onChoose={chooseStatus}
                                />
                                <OutcomeButton
                                    status="callback"
                                    current={status}
                                    pending={pendingStatus}
                                    disabled={updating}
                                    tone="plain"
                                    expanded={timing === 'callback'}
                                    onChoose={chooseStatus}
                                />
                                <span className="hidden flex-1 @3xl:block" />
                                <OutcomeButton
                                    status="confirmed_followup"
                                    current={status}
                                    pending={pendingStatus}
                                    disabled={updating}
                                    tone="soft"
                                    expanded={timing === 'confirmed_followup'}
                                    onChoose={chooseStatus}
                                />
                                {status === 'confirmed' && onCreateShipment ? (
                                    <Button
                                        type="button"
                                        className="h-11 flex-[1_1_100%] rounded-[10px] px-6 text-[15px] font-bold @md:flex-none"
                                        disabled={updating || order.is_test}
                                        onClick={() => onCreateShipment(order)}
                                    >
                                        <Truck className="size-[17px]" />
                                        {t('Create shipment')}
                                    </Button>
                                ) : (
                                    <OutcomeButton
                                        status="confirmed"
                                        current={status}
                                        pending={pendingStatus}
                                        disabled={updating}
                                        tone="main"
                                        onChoose={chooseStatus}
                                    />
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Announces the result of a status change to screen readers. */}
            <output className="sr-only" aria-live="polite">
                {updating && pendingStatus
                    ? t('Saving :status…', {
                          status: t(confirmationStatusLabels[pendingStatus]),
                      })
                    : `${t(confirmationStatusLabels[status])} — ${order.customer_name ?? t('this order')}`}
            </output>

            {/* Both refresh on close: each changes the order it was opened
                from, and the pane would keep showing the old copy. */}
            <BlacklistOrderDialog
                open={blacklistOpen}
                onOpenChange={(open) => {
                    setBlacklistOpen(open);

                    if (!open) {
                        onStatusChanged?.();
                    }
                }}
                order={order}
            />
            <CancelOrderDialog
                open={cancelOpen}
                onOpenChange={(open) => {
                    setCancelOpen(open);

                    if (!open) {
                        onStatusChanged?.();
                    }
                }}
                order={order}
            />
            <AlertDialog open={fakeOpen} onOpenChange={setFakeOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('Mark this as a fake order?')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t(
                                'This counts against :customer in future duplicate and blacklist checks, which can block their next order. Use it for prank orders, not for a client who changed their mind.',
                                {
                                    customer: order.customer_phone
                                        ? `${order.customer_name ?? t('this customer')} (${order.customer_phone})`
                                        : (order.customer_name ??
                                          t('this customer')),
                                },
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>
                            {t("Don't mark it")}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            className={buttonVariants({
                                variant: 'destructive',
                            })}
                            onClick={() => applyStatus('fake')}
                        >
                            {t('Mark fake')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

/**
 * Step 2: the points to say out loud, and the delivery details the
 * customer corrects while answering them. Each field saves when left.
 */
function CheckWithCustomer({
    order,
    disabled,
    onSave,
}: {
    order: Order;
    disabled: boolean;
    onSave: (patch: DetailsPatch) => Promise<boolean>;
}) {
    const { t } = useTranslation();
    const [checked, setChecked] = useState<Record<string, boolean>>({});
    // What the order held when the call started: a field that differs
    // from it is marked, so the agent sees what they changed.
    const [original] = useState({
        address: order.customer_address ?? '',
        city: order.customer_city ?? '',
    });

    const firstItem = order.items?.[0];
    const variant = firstItem?.variant?.option_values
        ?.map((value) => value.value)
        .join(' · ');
    const points = [
        {
            id: 'name',
            title: t('Name & phone'),
            detail: [order.customer_name, order.customer_phone]
                .filter(Boolean)
                .join(' · '),
        },
        {
            id: 'address',
            title: t('Address & city'),
            detail:
                [order.customer_address, order.customer_city]
                    .filter(Boolean)
                    .join(', ') || '—',
        },
        {
            id: 'product',
            title: t('Product & option'),
            detail: firstItem
                ? [
                      firstItem.product_name_snapshot,
                      variant,
                      (order.items?.length ?? 0) > 1
                          ? t('+:count more', {
                                count: (order.items?.length ?? 0) - 1,
                            })
                          : null,
                  ]
                      .filter(Boolean)
                      .join(' · ')
                : '—',
        },
        {
            id: 'total',
            title: t('Total price'),
            detail: t(':amount MAD, paid on delivery', {
                amount: money(order.total_amount),
            }),
        },
    ];
    const done = points.filter((point) => checked[point.id]).length;

    return (
        <section className="rounded-2xl border bg-card p-4 @2xl:p-5">
            <div className="mb-1.5 flex items-center gap-2.5">
                <StepDot>2</StepDot>
                <h3 className="flex-1 text-base font-bold">
                    {t('Check with the customer')}
                </h3>
                <span
                    className={cn(
                        'text-[13px] font-semibold tabular-nums',
                        done === points.length
                            ? 'text-success-text'
                            : 'text-muted-foreground',
                    )}
                >
                    {t(':done of :total checked', {
                        done,
                        total: points.length,
                    })}
                </span>
            </div>
            <p className="mb-3.5 ml-[38px] text-[13px] text-muted-foreground">
                {t('Tick each point while you talk.')}
            </p>
            <div className="grid gap-2.5 @lg:grid-cols-2">
                {points.map((point) => (
                    <label
                        key={point.id}
                        className={cn(
                            'flex cursor-pointer items-start gap-2.5 rounded-xl border p-3',
                            checked[point.id] &&
                                'border-primary/30 bg-primary/10',
                        )}
                    >
                        <Checkbox
                            className="mt-0.5 size-5"
                            checked={checked[point.id] === true}
                            onCheckedChange={(value) =>
                                setChecked((current) => ({
                                    ...current,
                                    [point.id]: value === true,
                                }))
                            }
                        />
                        <span className="min-w-0">
                            <span className="block font-semibold">
                                {point.title}
                            </span>
                            <span
                                className="block text-xs break-words text-muted-foreground"
                                dir="auto"
                            >
                                {point.detail}
                            </span>
                        </span>
                    </label>
                ))}
            </div>

            <div className="my-[18px] h-px bg-border" />
            <p className="mb-2.5 text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
                {t('Delivery details')}
            </p>
            {disabled && (
                <p className="mb-2.5 text-[13px] text-muted-foreground">
                    {t(
                        'This order is shipped: these details can no longer be changed here.',
                    )}
                </p>
            )}
            <fieldset
                disabled={disabled}
                className="grid gap-3 @lg:grid-cols-2"
            >
                <div className="@lg:col-span-2">
                    <FieldLabel
                        htmlFor="queue-address"
                        changed={
                            (order.customer_address ?? '') !== original.address
                        }
                    >
                        {t('Address')}
                    </FieldLabel>
                    <SavedField
                        id="queue-address"
                        value={order.customer_address ?? ''}
                        maxLength={1000}
                        required
                        placeholder={t('Street, area, landmark (near…)')}
                        changed={
                            (order.customer_address ?? '') !== original.address
                        }
                        onSave={(value) => onSave({ customer_address: value })}
                    />
                </div>
                <div className="@lg:col-span-2">
                    <FieldLabel
                        htmlFor="queue-city"
                        changed={(order.customer_city ?? '') !== original.city}
                    >
                        {t('City')}
                    </FieldLabel>
                    <SavedField
                        id="queue-city"
                        value={order.customer_city ?? ''}
                        maxLength={255}
                        changed={(order.customer_city ?? '') !== original.city}
                        onSave={(value) =>
                            onSave({ customer_city: value || null })
                        }
                    />
                </div>
                <div>
                    <FieldLabel htmlFor="queue-phone2">
                        {t('Second phone')}{' '}
                        <span className="font-normal text-muted-foreground">
                            ({t('optional')})
                        </span>
                    </FieldLabel>
                    <SavedField
                        id="queue-phone2"
                        inputMode="tel"
                        value={order.customer_phone_secondary ?? ''}
                        maxLength={30}
                        placeholder="06 …"
                        onSave={(value) =>
                            onSave({ customer_phone_secondary: value || null })
                        }
                    />
                </div>
                <div>
                    <FieldLabel htmlFor="queue-time">
                        {t('Preferred delivery time')}
                    </FieldLabel>
                    <Select
                        value={order.preferred_delivery_time ?? 'any'}
                        disabled={disabled}
                        onValueChange={(value) =>
                            void onSave({
                                preferred_delivery_time:
                                    value === 'any' ? null : value,
                            })
                        }
                    >
                        <SelectTrigger
                            id="queue-time"
                            className="h-11 w-full rounded-[10px]"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="any">{t('Any time')}</SelectItem>
                            <SelectItem value="morning">
                                {t('Morning')}
                            </SelectItem>
                            <SelectItem value="afternoon">
                                {t('Afternoon')}
                            </SelectItem>
                            <SelectItem value="evening">
                                {t('Evening')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </fieldset>
        </section>
    );
}

/** Parcel settings the courier receives; closed until someone needs them. */
function ParcelOptions({
    order,
    disabled,
    onSave,
}: {
    order: Order;
    disabled: boolean;
    onSave: (patch: DetailsPatch) => Promise<boolean>;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    const summary = [
        order.parcel_open ? t('Can be opened') : t('Cannot be opened'),
        order.parcel_fragile ? t('Fragile') : t('Not fragile'),
        order.parcel_replace ? t('Exchange') : null,
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <Collapsible
            open={open}
            onOpenChange={setOpen}
            className="rounded-2xl border bg-card px-4 @2xl:px-5"
        >
            <CollapsibleTrigger className="flex min-h-14 w-full items-center justify-between gap-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                <span className="font-semibold">{t('Parcel options')}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                    <span className="truncate">{summary}</span>
                    <ChevronDown
                        aria-hidden
                        className={cn(
                            'size-4 flex-none transition-transform',
                            open && 'rotate-180',
                        )}
                    />
                </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <fieldset disabled={disabled} className="pb-[18px]">
                    <FieldLabel htmlFor="queue-nature">
                        {t('Nature of goods')}
                    </FieldLabel>
                    <SavedField
                        id="queue-nature"
                        value={order.parcel_nature ?? ''}
                        maxLength={255}
                        placeholder={t('e.g. Clothing')}
                        onSave={(value) =>
                            onSave({ parcel_nature: value || null })
                        }
                    />
                    <div className="my-3 flex flex-wrap gap-x-5 gap-y-2.5 text-[13px]">
                        {(
                            [
                                ['parcel_open', t('Can be opened')],
                                ['parcel_fragile', t('Fragile')],
                                ['parcel_replace', t('Exchange')],
                            ] as const
                        ).map(([field, label]) => (
                            <label
                                key={field}
                                className="flex cursor-pointer items-center gap-2"
                            >
                                <Switch
                                    checked={order[field] === true}
                                    disabled={disabled}
                                    onCheckedChange={(value) =>
                                        void onSave({ [field]: value })
                                    }
                                />
                                {label}
                            </label>
                        ))}
                    </div>
                    <FieldLabel htmlFor="queue-courier-note">
                        {t('Note for the courier')}
                    </FieldLabel>
                    <SavedField
                        id="queue-courier-note"
                        value={order.parcel_note ?? ''}
                        maxLength={255}
                        placeholder={t('e.g. Call before arriving')}
                        onSave={(value) =>
                            onSave({ parcel_note: value || null })
                        }
                    />
                </fieldset>
            </CollapsibleContent>
        </Collapsible>
    );
}

/** Asks when to ring again, for a callback or a follow-up. */
function TimeDrawer({
    status,
    current,
    saving,
    onSave,
    onClose,
}: {
    status: OrderConfirmationStatus;
    current: string | null;
    saving: boolean;
    onSave: (when: string | null) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const callback = status === 'callback';
    const choices = callback ? CALLBACK_CHOICES : FOLLOWUP_CHOICES;
    const [picked, setPicked] = useState<number | null>(null);
    const [custom, setCustom] = useState('');

    const save = () => {
        if (picked !== null) {
            onSave(choices[picked].when());
        } else if (custom !== '') {
            onSave(new Date(custom).toISOString());
        } else {
            // No time is a valid answer: "call back, whenever".
            onSave(null);
        }
    };

    return (
        <div className="border-b px-4 pt-3.5 pb-3 @2xl:px-5">
            <p className="mb-2 font-semibold">
                {callback
                    ? t('Callback: when should you call back?')
                    : t('Confirmed (follow-up): when do you check again?')}
                {current && (
                    <span className="ml-2 text-[13px] font-normal text-muted-foreground">
                        {t('Now set to :when', {
                            when: formatDateTime(current),
                        })}
                    </span>
                )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
                {choices.map((choice, index) => (
                    <button
                        key={choice.label}
                        type="button"
                        aria-pressed={picked === index}
                        className="h-10 rounded-full border bg-card px-3.5 font-semibold outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                        onClick={() => {
                            setPicked(picked === index ? null : index);
                            setCustom('');
                        }}
                    >
                        {t(choice.label)}
                    </button>
                ))}
                <Label htmlFor="queue-when" className="sr-only">
                    {t('Other date and time')}
                </Label>
                <Input
                    id="queue-when"
                    type="datetime-local"
                    value={custom}
                    onChange={(event) => {
                        setCustom(event.target.value);
                        setPicked(null);
                    }}
                    className="h-10 w-[220px] rounded-[10px]"
                />
                <span className="flex-1" />
                <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-[10px]"
                    onClick={onClose}
                >
                    {t('Go back')}
                </Button>
                <Button
                    type="button"
                    className="h-10 rounded-[10px] font-semibold"
                    disabled={saving}
                    onClick={save}
                >
                    {saving && <Loader2 className="animate-spin" />}
                    {callback ? t('Save callback') : t('Save follow-up')}
                </Button>
            </div>
        </div>
    );
}

function OutcomeButton({
    status,
    current,
    pending,
    disabled,
    tone,
    expanded,
    onChoose,
}: {
    status: OrderConfirmationStatus;
    current: OrderConfirmationStatus;
    pending: OrderConfirmationStatus | null;
    disabled: boolean;
    tone: 'amber' | 'red' | 'plain' | 'soft' | 'main';
    /** Set on the two outcomes that open the time picker. */
    expanded?: boolean;
    onChoose: (status: OrderConfirmationStatus) => void;
}) {
    const { t } = useTranslation();
    const isCurrent = current === status;
    const saving = pending === status;

    return (
        <button
            type="button"
            disabled={disabled}
            aria-pressed={isCurrent}
            aria-expanded={expanded}
            aria-keyshortcuts={STATUS_KEYS[status]}
            onClick={() => onChoose(status)}
            className={cn(
                'inline-flex h-11 items-center gap-2 rounded-[10px] border px-3 font-semibold transition-[filter,background-color] outline-none hover:brightness-[0.97] focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60',
                tone === 'amber' &&
                    'h-10 border-warning/40 bg-warning/10 text-warning-text',
                tone === 'red' &&
                    'border-destructive/30 bg-card text-destructive-text',
                tone === 'plain' && 'bg-card',
                tone === 'soft' &&
                    'border-primary/30 bg-primary/10 px-3.5 text-primary',
                tone === 'main' &&
                    'flex-[1_1_100%] justify-center border-transparent bg-primary px-6 text-[15px] font-bold text-primary-foreground @md:flex-none',
                isCurrent &&
                    'ring-2 ring-primary ring-offset-1 ring-offset-card',
            )}
        >
            {saving ? (
                <Loader2 className="size-4 animate-spin" />
            ) : isCurrent || tone === 'main' ? (
                <Check className="size-4" strokeWidth={2.4} aria-hidden />
            ) : (
                tone !== 'soft' && (
                    <span
                        aria-hidden
                        className={cn(
                            'size-[7px] flex-none rounded-full',
                            tone === 'red' ? 'bg-destructive' : 'bg-warning',
                        )}
                    />
                )
            )}
            {t(confirmationStatusLabels[status])}
            <Kbd
                aria-hidden
                className={cn(
                    'hidden @2xl:inline-flex',
                    tone === 'main' && 'bg-white/20 text-primary-foreground',
                )}
            >
                {STATUS_KEYS[status]}
            </Kbd>
        </button>
    );
}

/**
 * A field that saves when left, if its text changed. Keeps its own draft
 * so a refetch of the order never overwrites what is being typed.
 */
function SavedField({
    value,
    onSave,
    multiline = false,
    required = false,
    changed = false,
    className,
    ...props
}: {
    value: string;
    onSave: (value: string) => Promise<boolean>;
    multiline?: boolean;
    required?: boolean;
    /** Tints the field: its saved value differs from the call's start. */
    changed?: boolean;
    className?: string;
    id?: string;
    placeholder?: string;
    maxLength?: number;
    inputMode?: 'tel' | 'text';
    'aria-label'?: string;
}) {
    const [draft, setDraft] = useState(value);

    const commit = () => {
        const next = draft.trim();

        if (next === value.trim()) {
            return;
        }

        // An emptied required field goes back to what was saved.
        if (required && next === '') {
            setDraft(value);

            return;
        }

        void onSave(next).then((saved) => {
            if (!saved) {
                setDraft(value);
            }
        });
    };

    const shared = {
        ...props,
        value: draft,
        onBlur: commit,
        className: cn(
            'rounded-[10px]',
            changed && 'border-warning bg-warning/10',
            className,
        ),
    };

    return multiline ? (
        <Textarea
            {...shared}
            rows={3}
            onChange={(event) => setDraft(event.target.value)}
            className={cn('min-h-[84px]', shared.className)}
        />
    ) : (
        <Input
            {...shared}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === 'Enter') {
                    event.currentTarget.blur();
                }
            }}
            className={cn('h-11', shared.className)}
        />
    );
}

function FieldLabel({
    htmlFor,
    changed = false,
    children,
}: {
    htmlFor: string;
    changed?: boolean;
    children: React.ReactNode;
}) {
    const { t } = useTranslation();

    return (
        <Label
            htmlFor={htmlFor}
            className="mb-1 block text-[13px] font-medium text-foreground/80"
        >
            {children}
            {changed && (
                <span className="ml-2 rounded-full bg-warning/15 px-2 py-px align-middle text-[11px] font-semibold text-warning-text">
                    {t('Changed')}
                </span>
            )}
        </Label>
    );
}

function StepDot({ children }: { children: React.ReactNode }) {
    return (
        <span className="flex size-7 flex-none items-center justify-center rounded-full bg-primary text-[13px] font-bold text-primary-foreground">
            {children}
        </span>
    );
}

function StepTitle({
    step,
    children,
}: {
    step: number;
    children: React.ReactNode;
}) {
    return (
        <div className="mb-4 flex items-center gap-2.5">
            <StepDot>{step}</StepDot>
            <h3 className="text-base font-bold">{children}</h3>
        </div>
    );
}

function RowName({
    className,
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                'w-full text-xs font-semibold tracking-[0.05em] uppercase @3xl:w-[104px]',
                className,
            )}
        >
            {children}
        </span>
    );
}

function Tag({
    className,
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                className,
            )}
        >
            {children}
        </span>
    );
}

function Fact({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right font-medium">{children}</dd>
        </div>
    );
}
