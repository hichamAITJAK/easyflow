import { router, usePage } from '@inertiajs/react';
import {
    Box,
    Check,
    Clock,
    Copy,
    MapPin,
    MoreHorizontal,
    Phone,
    Store as StoreIcon,
    TriangleAlert,
    Truck,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import OrderController, {
    updateDetails,
    updateStatus,
} from '@/actions/App/Http/Controllers/Orders/OrderController';
import { WhatsAppIcon } from '@/components/icons/whatsapp-icon';
import { canChangeRecipient } from '@/components/orders/change-recipient-dialog';
import {
    AssignedAgent,
    SamePhoneOrders,
} from '@/components/orders/order-detail';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { formatDateTime, formatRelativeTime } from '@/lib/format';
import { FulfillmentApiError, request } from '@/lib/fulfillment-api';
import {
    cancellationReasonLabels,
    confirmationStatusColors,
    confirmationStatusLabels,
    deliveryStatusColors,
    deliveryStatusLabels,
    MANUALLY_SELECTABLE_CONFIRMATION_STATUSES,
    orderSourceLabel,
    returnReasonLabels,
    statusEventLabel,
} from '@/lib/order-status';
import { formatMoroccoPhoneForWhatsApp } from '@/lib/phone';
import { cn } from '@/lib/utils';
import type { AgentOption } from '@/pages/orders/columns';
import type { Order, OrderConfirmationStatus, PageProps } from '@/types';

type OrderAction = (order: Order) => void;

/** What the popup may save in place, one field at a time. */
type OrderDetailsPatch = Partial<
    Pick<
        Order,
        | 'notes'
        | 'parcel_note'
        | 'parcel_nature'
        | 'parcel_open'
        | 'parcel_fragile'
        | 'parcel_replace'
    >
>;

const money = (value: string | number | null | undefined) =>
    Number(value ?? 0).toFixed(2);

/**
 * The order popup: everything about one order, and everything that can be
 * done with it, without leaving the list.
 *
 * The row's own data opens instantly; OrderController::show() then fills
 * in what the list never loads (history, courier steps, product images,
 * the other orders from the same phone). Status, agent and the dialogs it
 * opens go through the same routes as the table, so the list behind it
 * updates too; the note and the parcel details save by themselves as each
 * field is left.
 */
export function OrderViewDialog({
    open,
    onOpenChange,
    order,
    agents,
    isAdmin = false,
    onCreateShipment,
    onEdit,
    onCancel,
    onDelete,
    onBlacklist,
    onAddReview,
    onChangeRecipient,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    order: Order | null;
    /** Admin only: turns the agent into an assign control. */
    agents?: AgentOption[];
    /** Costs, IP address and deletion are the admin's. */
    isAdmin?: boolean;
    onCreateShipment?: OrderAction;
    onEdit?: OrderAction;
    onCancel?: OrderAction;
    onDelete?: OrderAction;
    onBlacklist?: OrderAction;
    /** Save what the customer sent about a product of this order. */
    onAddReview?: OrderAction;
    onChangeRecipient?: OrderAction;
}) {
    const { t } = useTranslation();
    const { auth } = usePage<PageProps>().props;

    const [detail, setDetail] = useState<Order | null>(null);
    const [pendingStatus, setPendingStatus] =
        useState<OrderConfirmationStatus | null>(null);
    const [showSamePhone, setShowSamePhone] = useState(false);

    const orderId = order?.id ?? null;
    // The list row changes whenever something outside the popup touched
    // the order (the cancel dialog, a shipment…): fetch the detail again.
    const orderStamp = order?.updated_at ?? null;

    const refetch = useCallback(() => {
        if (orderId === null) {
            return Promise.resolve();
        }

        return fetch(OrderController.show.url(orderId), {
            headers: { Accept: 'application/json' },
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { order: Order } | null) => {
                if (data) {
                    setDetail(data.order);
                }
            })
            .catch(() => undefined);
    }, [orderId]);

    useEffect(() => {
        if (!open || orderId === null) {
            return;
        }

        let cancelled = false;

        fetch(OrderController.show.url(orderId), {
            headers: { Accept: 'application/json' },
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { order: Order } | null) => {
                if (!cancelled && data) {
                    setDetail(data.order);
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [open, orderId, orderStamp]);

    if (!order) {
        return null;
    }

    // The fetched detail, once it is this order's; the list row until then.
    const current = detail?.id === order.id ? detail : order;
    const hasDetail = detail?.id === order.id;

    const isAgent = auth.user?.role === 'confirmation_agent';
    const shipped =
        current.courier_tracking_number !== null ||
        current.delivery_guy != null ||
        current.confirmation_status === 'submitted_to_courier';
    // A delivered order is closed to confirmation agents (server-side too).
    const locked = isAgent && current.delivery_status === 'delivered';
    const cancelled = current.confirmation_status === 'cancelled';
    const readyToShip =
        !shipped &&
        (current.confirmation_status === 'confirmed' ||
            current.confirmation_status === 'confirmed_followup');
    const editable = current.delivery_status === null;

    const applyStatus = (value: OrderConfirmationStatus) => {
        if (value === current.confirmation_status || locked) {
            return;
        }

        if (value === 'cancelled') {
            onCancel?.(current);

            return;
        }

        setPendingStatus(value);
        router.patch(
            updateStatus.url(current.id),
            { confirmation_status: value },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => {
                    void refetch().finally(() => setPendingStatus(null));
                },
            },
        );
    };

    const saveDetails = async (patch: OrderDetailsPatch) => {
        try {
            const { order: saved } = await request<{
                order: OrderDetailsPatch & { updated_at: string };
            }>(updateDetails.url(current.id), patch);

            setDetail((previous) =>
                previous && previous.id === current.id
                    ? { ...previous, ...saved }
                    : previous,
            );
            toast.success(t('Saved'));
        } catch (error) {
            toast.error(
                error instanceof FulfillmentApiError
                    ? error.message
                    : t('Could not save. Try again.'),
            );
            void refetch();
        }
    };

    const items = current.items ?? [];
    const itemsTotal = items.reduce(
        (sum, item) => sum + Number(item.unit_price) * item.quantity,
        0,
    );
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const upsell = Number(current.upsell_amount ?? 0);
    const events = current.status_events ?? [];
    // Stored oldest first; shown newest first, like the status history.
    const tracking = [...(current.courier_tracking_events ?? [])].reverse();
    const samePhone = current.same_phone_orders ?? [];

    const reference = current.reference ?? `#${current.id}`;
    const phone = current.customer_phone ?? '';
    const whatsapp = phone ? formatMoroccoPhoneForWhatsApp(phone) : null;
    const externalId = current.external_order_id
        ? String(current.external_order_id).split('/').pop()
        : null;
    const platform = current.store?.platform?.name;
    const source = platform ?? t(orderSourceLabel(current.source_platform));
    const courierName =
        current.delivery_account?.courier?.name ??
        (current.delivery_guy
            ? t('Own delivery · :name', { name: current.delivery_guy.name })
            : null);

    const menu = [
        onEdit &&
            editable && {
                label: t('Edit order'),
                run: () => onEdit(current),
            },
        onChangeRecipient &&
            canChangeRecipient(current) && {
                label: t('Change recipient'),
                run: () => onChangeRecipient(current),
            },
        onCreateShipment &&
            readyToShip && {
                label: t('Create shipment'),
                run: () => onCreateShipment(current),
            },
        // A happy customer's message is saved against the product, so the
        // order needs at least one line linked to a product.
        onAddReview &&
            items.some((item) => item.product_id !== null) && {
                label: t('Add review'),
                run: () => onAddReview(current),
            },
        onBlacklist &&
            !current.is_blacklist_flagged && {
                label: t('Blacklist customer'),
                run: () => onBlacklist(current),
            },
    ].filter(Boolean) as { label: string; run: () => void }[];

    const canDelete = isAdmin && onDelete;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                showCloseButton={false}
                aria-describedby={undefined}
                className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none bg-muted p-0 sm:h-[min(90vh,860px)] sm:max-w-[960px] sm:rounded-2xl"
            >
                {/* header · stays put */}
                <header className="flex-none border-b bg-card px-4 pt-3.5 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <div className="flex items-center gap-1">
                            <DialogTitle className="font-mono text-lg font-bold tracking-tight sm:text-xl">
                                {reference}
                            </DialogTitle>
                            <CopyIconButton
                                value={reference}
                                label={t('Copy reference')}
                            />
                        </div>
                        <DialogDescription className="sr-only">
                            {t('Order details')}
                        </DialogDescription>

                        <Badge
                            variant="outline"
                            className={cn(
                                'gap-1.5 border-transparent font-semibold',
                                confirmationStatusColors[
                                    current.confirmation_status
                                ],
                            )}
                        >
                            {pendingStatus !== null ? (
                                <Spinner className="size-3" />
                            ) : (
                                <span className="size-1.5 rounded-full bg-current" />
                            )}
                            {t(
                                confirmationStatusLabels[
                                    current.confirmation_status
                                ],
                            )}
                        </Badge>
                        <Badge variant="outline" className="font-medium">
                            {source}
                        </Badge>
                        {current.is_test && (
                            <Badge
                                variant="outline"
                                className="border-dashed font-medium text-muted-foreground"
                            >
                                {t('Test order')}
                            </Badge>
                        )}
                        {current.is_blacklist_flagged && (
                            <Badge variant="destructive">
                                {t('Blacklisted')}
                            </Badge>
                        )}

                        <div className="ml-auto flex items-center gap-2">
                            {(menu.length > 0 || canDelete) && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            aria-label={t('More actions')}
                                        >
                                            <MoreHorizontal />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        {menu.map((entry) => (
                                            <DropdownMenuItem
                                                key={entry.label}
                                                onSelect={entry.run}
                                            >
                                                {entry.label}
                                            </DropdownMenuItem>
                                        ))}
                                        {canDelete && (
                                            <>
                                                {menu.length > 0 && (
                                                    <DropdownMenuSeparator />
                                                )}
                                                <DropdownMenuItem
                                                    variant="destructive"
                                                    onSelect={() =>
                                                        onDelete(current)
                                                    }
                                                >
                                                    {t('Delete order')}
                                                </DropdownMenuItem>
                                            </>
                                        )}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                            <DialogClose asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="max-sm:hidden"
                                    aria-label={t('Close')}
                                >
                                    <X />
                                </Button>
                            </DialogClose>
                        </div>
                    </div>

                    <dl className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground sm:text-[13px]">
                        {current.store?.name && (
                            <MetaItem icon>
                                <StoreIcon className="size-3.5" />
                                <strong className="font-semibold text-foreground">
                                    {current.store.name}
                                </strong>
                            </MetaItem>
                        )}
                        {externalId && (
                            <MetaItem>
                                {t('Store order')}{' '}
                                <strong className="font-semibold text-foreground">
                                    #{externalId}
                                </strong>
                            </MetaItem>
                        )}
                        {current.ordered_at && (
                            <MetaItem>
                                {t('Ordered')}{' '}
                                <strong className="font-semibold text-foreground">
                                    {formatDateTime(current.ordered_at)}
                                </strong>
                            </MetaItem>
                        )}
                        <MetaItem>
                            {t('Added to EasyFlow')}{' '}
                            {formatDateTime(current.created_at)}
                        </MetaItem>
                        <MetaItem>
                            {t('Last change')}{' '}
                            {formatRelativeTime(current.updated_at)}
                        </MetaItem>
                    </dl>
                </header>

                {/* the one scrolling region */}
                <div className="min-h-0 flex-1 overflow-y-auto">
                    {current.is_duplicate_flagged && (
                        <div className="mx-3 mt-3 sm:mx-6 sm:mt-4">
                            <div
                                role="status"
                                className="flex items-center gap-2.5 rounded-xl border border-[#EFA22C]/45 bg-[#EFA22C]/10 px-3.5 py-2.5 text-[13px] text-[#8A5A08] dark:text-[#F3C272]"
                            >
                                <TriangleAlert className="size-4 shrink-0" />
                                <span className="min-w-0">
                                    <strong className="font-semibold">
                                        {t('Possible duplicate.')}
                                    </strong>{' '}
                                    {samePhone.length > 0
                                        ? t(
                                              samePhone.length === 1
                                                  ? 'This phone number has :count other order.'
                                                  : 'This phone number has :count other orders.',
                                              { count: samePhone.length },
                                          )
                                        : t(
                                              'This phone number has another order.',
                                          )}
                                </span>
                                {samePhone.length > 0 && (
                                    <button
                                        type="button"
                                        className="ml-auto shrink-0 font-semibold underline-offset-4 hover:underline"
                                        aria-expanded={showSamePhone}
                                        onClick={() =>
                                            setShowSamePhone((shown) => !shown)
                                        }
                                    >
                                        {showSamePhone
                                            ? t('Hide')
                                            : t('View orders')}
                                    </button>
                                )}
                            </div>
                            {showSamePhone && samePhone.length > 0 && (
                                <div className="mt-2">
                                    <SamePhoneOrders orders={samePhone} />
                                </div>
                            )}
                        </div>
                    )}

                    <div className="grid gap-3 p-3 sm:gap-4 sm:p-6 sm:pt-4 lg:grid-cols-[minmax(0,1fr)_300px]">
                        {/* left */}
                        <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
                            <section
                                aria-label={t('Customer')}
                                className="overflow-hidden rounded-[14px] border bg-card"
                            >
                                <div className="flex items-end justify-between gap-3 bg-foreground px-4 py-4 text-background sm:px-5">
                                    <div>
                                        <SectionLabel className="text-background/70">
                                            {t('Cash to collect')}
                                        </SectionLabel>
                                        <p className="mt-0.5 text-[28px] leading-tight font-bold tracking-tight tabular-nums sm:text-3xl">
                                            {money(current.total_amount)}{' '}
                                            <span className="text-[15px] font-medium text-background/70">
                                                MAD
                                            </span>
                                        </p>
                                    </div>
                                    <p className="text-right text-[13px] text-background/70">
                                        {t(
                                            itemCount === 1
                                                ? ':count item'
                                                : ':count items',
                                            { count: itemCount },
                                        )}{' '}
                                        · {t('Cash on delivery')}
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-start gap-4 px-4 py-4 sm:flex-nowrap sm:px-5">
                                    <span
                                        aria-hidden="true"
                                        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold text-muted-foreground"
                                    >
                                        {initials(current.customer_name)}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-base font-semibold break-words">
                                            {current.customer_name ?? '—'}
                                        </p>
                                        {phone && (
                                            <p className="mt-0.5 flex items-center gap-1 text-[15px] font-medium tracking-wide tabular-nums">
                                                {phone}
                                                <CopyIconButton
                                                    value={phone}
                                                    label={t('Copy phone')}
                                                />
                                            </p>
                                        )}
                                        {(current.customer_address ||
                                            current.customer_city) && (
                                            <p className="mt-2 flex items-start gap-2 text-sm">
                                                <MapPin className="mt-0.5 size-[15px] shrink-0 text-muted-foreground" />
                                                <span className="min-w-0 break-words">
                                                    {current.customer_address}
                                                    {current.customer_city && (
                                                        <span className="ml-1.5 inline-block rounded-md bg-muted px-2 py-px text-xs font-semibold">
                                                            {
                                                                current.customer_city
                                                            }
                                                        </span>
                                                    )}
                                                </span>
                                            </p>
                                        )}
                                    </div>
                                    {phone && (
                                        <div className="flex w-full shrink-0 gap-2 sm:w-auto sm:flex-col">
                                            <Button
                                                asChild
                                                className="h-12 flex-1 gap-2 rounded-xl sm:h-10 sm:rounded-lg"
                                            >
                                                <a href={`tel:${phone}`}>
                                                    <Phone />
                                                    {t('Call')}
                                                </a>
                                            </Button>
                                            {whatsapp && (
                                                <Button
                                                    asChild
                                                    variant="outline"
                                                    className="h-12 flex-1 gap-2 rounded-xl border-[#16A08E]/40 bg-[#16A08E]/8 text-[#0C7D6F] hover:bg-[#16A08E]/15 hover:text-[#0C7D6F] sm:h-10 sm:rounded-lg dark:text-[#4CC7B4]"
                                                >
                                                    <a
                                                        href={`https://wa.me/${whatsapp}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        <WhatsAppIcon className="size-4" />
                                                        WhatsApp
                                                    </a>
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </section>

                            <section
                                aria-label={t('Products')}
                                className="overflow-hidden rounded-[14px] border bg-card"
                            >
                                <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 sm:px-5">
                                    <SectionLabel>{t('Products')}</SectionLabel>
                                    {onEdit && editable && (
                                        <button
                                            type="button"
                                            className="py-1 text-[13px] font-semibold text-primary underline-offset-4 hover:underline"
                                            onClick={() => onEdit(current)}
                                        >
                                            + {t('Add product')}
                                        </button>
                                    )}
                                </div>

                                {items.length === 0 ? (
                                    <p className="px-5 py-6 text-center text-[13px] text-muted-foreground">
                                        {hasDetail
                                            ? t('No products on this order.')
                                            : t('Loading…')}
                                    </p>
                                ) : (
                                    <>
                                        <div className="hidden grid-cols-[minmax(0,1fr)_70px_90px_100px] gap-3 px-5 py-2.5 text-xs font-medium text-muted-foreground sm:grid">
                                            <span>{t('Item')}</span>
                                            <span className="text-center">
                                                {t('Qty')}
                                            </span>
                                            <span className="text-right">
                                                {t('Unit price')}
                                            </span>
                                            <span className="text-right">
                                                {t('Total')}
                                            </span>
                                        </div>
                                        {items.map((item) => (
                                            <div
                                                key={item.id}
                                                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_70px_90px_100px] sm:px-5"
                                            >
                                                <div className="flex min-w-0 items-center gap-3">
                                                    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border bg-muted text-muted-foreground">
                                                        {item.product
                                                            ?.thumbnail ? (
                                                            <img
                                                                src={
                                                                    item.product
                                                                        .thumbnail
                                                                }
                                                                alt=""
                                                                loading="lazy"
                                                                className="size-full object-cover"
                                                            />
                                                        ) : (
                                                            <Box className="size-5" />
                                                        )}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <p className="font-semibold break-words">
                                                            {item.product
                                                                ?.public_url ? (
                                                                <a
                                                                    href={
                                                                        item
                                                                            .product
                                                                            .public_url
                                                                    }
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="hover:underline"
                                                                >
                                                                    {
                                                                        item.product_name_snapshot
                                                                    }
                                                                </a>
                                                            ) : (
                                                                item.product_name_snapshot
                                                            )}
                                                        </p>
                                                        {(item.variant
                                                            ?.option_values
                                                            ?.length ?? 0) >
                                                            0 && (
                                                            <p className="mt-0.5 flex flex-wrap gap-1">
                                                                {item.variant?.option_values?.map(
                                                                    (
                                                                        optionValue,
                                                                    ) => (
                                                                        <Badge
                                                                            key={
                                                                                optionValue.id
                                                                            }
                                                                            variant="secondary"
                                                                            className="font-medium"
                                                                        >
                                                                            {optionValue
                                                                                .option
                                                                                ?.name
                                                                                ? `${optionValue.option.name}: ${optionValue.value}`
                                                                                : optionValue.value}
                                                                        </Badge>
                                                                    ),
                                                                )}
                                                            </p>
                                                        )}
                                                        <p className="text-xs text-muted-foreground tabular-nums">
                                                            <span className="sm:hidden">
                                                                {item.quantity}{' '}
                                                                ×{' '}
                                                                {money(
                                                                    item.unit_price,
                                                                )}
                                                                {item.sku_snapshot &&
                                                                    ' · '}
                                                            </span>
                                                            {item.sku_snapshot &&
                                                                `${t('SKU')} ${item.sku_snapshot}`}
                                                        </p>
                                                    </div>
                                                </div>
                                                <span className="hidden text-center font-medium tabular-nums sm:block">
                                                    × {item.quantity}
                                                </span>
                                                <span className="hidden text-right text-muted-foreground tabular-nums sm:block">
                                                    {money(item.unit_price)}
                                                </span>
                                                <span className="text-right font-semibold tabular-nums">
                                                    {money(
                                                        Number(
                                                            item.unit_price,
                                                        ) * item.quantity,
                                                    )}
                                                </span>
                                            </div>
                                        ))}
                                    </>
                                )}

                                <dl className="flex flex-col gap-1.5 border-t bg-muted/40 px-4 py-3.5 text-muted-foreground sm:px-5">
                                    <TotalRow
                                        label={t('Products')}
                                        value={`${money(itemsTotal)} MAD`}
                                    />
                                    {upsell !== 0 && (
                                        <TotalRow
                                            label={t('Upsell')}
                                            value={`${upsell > 0 ? '+' : '−'} ${money(Math.abs(upsell))} MAD`}
                                        />
                                    )}
                                    <div className="flex justify-between border-t border-dashed pt-1.5 text-[15px] font-bold text-foreground">
                                        <dt>{t('Total to collect')}</dt>
                                        <dd className="tabular-nums">
                                            {money(current.total_amount)} MAD
                                        </dd>
                                    </div>
                                </dl>
                            </section>

                            <section className="rounded-[14px] border bg-card px-4 py-4 sm:px-5">
                                <Label
                                    htmlFor="order-popup-notes"
                                    className="mb-2 block"
                                >
                                    <SectionLabel>
                                        {t('Order notes')}
                                    </SectionLabel>
                                </Label>
                                <SavedTextarea
                                    key={`notes-${current.id}`}
                                    id="order-popup-notes"
                                    value={current.notes ?? ''}
                                    placeholder={t(
                                        'Add a note for this order — call times, landmarks, customer requests…',
                                    )}
                                    onSave={(value) =>
                                        saveDetails({ notes: value || null })
                                    }
                                />
                            </section>

                            <section
                                aria-label={t('History')}
                                className="rounded-[14px] border bg-card"
                            >
                                <Tabs defaultValue="status" className="gap-0">
                                    <TabsList className="h-auto w-full justify-start gap-1 rounded-none border-b bg-transparent px-3 pt-2 pb-0">
                                        <HistoryTab value="status">
                                            {t('Status history')}
                                        </HistoryTab>
                                        <HistoryTab value="courier">
                                            {t('Courier tracking')}
                                        </HistoryTab>
                                    </TabsList>

                                    <TabsContent value="status">
                                        {!hasDetail ? (
                                            <TimelineSkeleton />
                                        ) : events.length === 0 ? (
                                            <EmptyState
                                                icon={Clock}
                                                title={t(
                                                    'No status changes yet',
                                                )}
                                                text={t(
                                                    'Each change — who made it, the note and the time — will be listed here.',
                                                )}
                                            />
                                        ) : (
                                            <Timeline
                                                steps={events.map((event) => ({
                                                    id: event.id,
                                                    title: event.from_status
                                                        ? `${t(statusEventLabel(event.from_status))} → ${t(statusEventLabel(event.to_status))}`
                                                        : t(
                                                              statusEventLabel(
                                                                  event.to_status,
                                                              ),
                                                          ),
                                                    meta: [
                                                        event.created_at
                                                            ? formatDateTime(
                                                                  event.created_at,
                                                              )
                                                            : null,
                                                        event.changed_by_user
                                                            ?.name,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · '),
                                                    note: event.note,
                                                }))}
                                            />
                                        )}
                                    </TabsContent>

                                    <TabsContent value="courier">
                                        {!hasDetail ? (
                                            <TimelineSkeleton />
                                        ) : tracking.length === 0 ? (
                                            <EmptyState
                                                icon={Truck}
                                                title={
                                                    shipped
                                                        ? t(
                                                              'No courier updates yet',
                                                          )
                                                        : t('Not shipped yet')
                                                }
                                                text={t(
                                                    'Courier updates appear here once the parcel is sent.',
                                                )}
                                            />
                                        ) : (
                                            <Timeline
                                                steps={tracking.map((step) => ({
                                                    id: step.id,
                                                    title: step.status,
                                                    meta: [
                                                        step.happened_at
                                                            ? formatDateTime(
                                                                  step.happened_at,
                                                              )
                                                            : null,
                                                        step.payment_state,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · '),
                                                    note: null,
                                                }))}
                                            />
                                        )}
                                    </TabsContent>
                                </Tabs>
                            </section>
                        </div>

                        {/* right */}
                        <aside className="flex min-w-0 flex-col gap-3 sm:gap-4">
                            <SideCard title={t('Confirmation')}>
                                <FieldLabel htmlFor="order-popup-status">
                                    {t('Status')}
                                </FieldLabel>
                                <Select
                                    value={current.confirmation_status}
                                    onValueChange={(value) =>
                                        applyStatus(
                                            value as OrderConfirmationStatus,
                                        )
                                    }
                                    disabled={locked || pendingStatus !== null}
                                >
                                    <SelectTrigger
                                        id="order-popup-status"
                                        className="!h-10 w-full rounded-[10px]"
                                    >
                                        <SelectValue>
                                            {t(
                                                confirmationStatusLabels[
                                                    current.confirmation_status
                                                ],
                                            )}
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent
                                        position="popper"
                                        align="start"
                                    >
                                        {MANUALLY_SELECTABLE_CONFIRMATION_STATUSES.map(
                                            ([value, label]) => (
                                                <SelectItem
                                                    key={value}
                                                    value={value}
                                                >
                                                    {t(label)}
                                                </SelectItem>
                                            ),
                                        )}
                                    </SelectContent>
                                </Select>
                                {locked && (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        {t(
                                            'This order is delivered: its status can no longer be changed.',
                                        )}
                                    </p>
                                )}

                                <FieldLabel className="mt-3">
                                    {t('Assigned agent')}
                                </FieldLabel>
                                {agents && isAdmin ? (
                                    <AssignedAgent
                                        order={current}
                                        agents={agents}
                                        onAssigned={() => void refetch()}
                                    />
                                ) : (
                                    <p className="text-sm font-medium">
                                        {current.assigned_agent?.name ??
                                            t('Unassigned')}
                                    </p>
                                )}

                                {current.cancellation_reason_code && (
                                    <ReasonLine
                                        label={t('Cancellation reason')}
                                        value={t(
                                            cancellationReasonLabels[
                                                current.cancellation_reason_code
                                            ],
                                        )}
                                    />
                                )}
                                {current.return_reason_code && (
                                    <ReasonLine
                                        label={t('Return reason')}
                                        value={t(
                                            returnReasonLabels[
                                                current.return_reason_code
                                            ],
                                        )}
                                    />
                                )}
                            </SideCard>

                            <SideCard
                                title={t('Delivery')}
                                aside={
                                    current.delivery_status ? (
                                        <Badge
                                            variant="outline"
                                            className={cn(
                                                'border-transparent font-semibold',
                                                deliveryStatusColors[
                                                    current.delivery_status
                                                ],
                                            )}
                                        >
                                            {t(
                                                deliveryStatusLabels[
                                                    current.delivery_status
                                                ],
                                            )}
                                        </Badge>
                                    ) : (
                                        <Badge variant="secondary">
                                            {t('Not shipped')}
                                        </Badge>
                                    )
                                }
                            >
                                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                                    <KeyValue
                                        label={t('Courier')}
                                        value={courierName}
                                    />
                                    <KeyValue label={t('Tracking')}>
                                        {current.courier_tracking_number ? (
                                            <span className="inline-flex items-center justify-end gap-1">
                                                <span className="font-mono break-all">
                                                    {
                                                        current.courier_tracking_number
                                                    }
                                                </span>
                                                <CopyIconButton
                                                    value={
                                                        current.courier_tracking_number
                                                    }
                                                    label={t(
                                                        'Copy tracking number',
                                                    )}
                                                />
                                            </span>
                                        ) : null}
                                    </KeyValue>
                                    <KeyValue
                                        label={t('Driver')}
                                        value={
                                            [
                                                current.delivery_driver_name,
                                                current.delivery_driver_phone,
                                            ]
                                                .filter(Boolean)
                                                .join(' · ') || null
                                        }
                                    />
                                    {current.shipped_at && (
                                        <KeyValue
                                            label={t('Shipped')}
                                            value={formatDateTime(
                                                current.shipped_at,
                                            )}
                                        />
                                    )}
                                </dl>
                            </SideCard>

                            <SideCard title={t('Parcel')}>
                                <FieldLabel htmlFor="order-popup-nature">
                                    {t('Nature of goods')}
                                </FieldLabel>
                                <SavedInput
                                    key={`nature-${current.id}`}
                                    id="order-popup-nature"
                                    value={current.parcel_nature ?? ''}
                                    placeholder={t('e.g. Food supplement')}
                                    disabled={shipped}
                                    onSave={(value) =>
                                        saveDetails({
                                            parcel_nature: value || null,
                                        })
                                    }
                                />

                                <div className="mt-3 flex flex-col gap-2.5 text-[13px]">
                                    <ParcelCheck
                                        label={t(
                                            'Customer can open the parcel',
                                        )}
                                        checked={current.parcel_open === true}
                                        disabled={shipped}
                                        onChange={(value) =>
                                            saveDetails({ parcel_open: value })
                                        }
                                    />
                                    <ParcelCheck
                                        label={t('Fragile')}
                                        checked={
                                            current.parcel_fragile === true
                                        }
                                        disabled={shipped}
                                        onChange={(value) =>
                                            saveDetails({
                                                parcel_fragile: value,
                                            })
                                        }
                                    />
                                    <ParcelCheck
                                        label={t(
                                            'Replacement of an earlier order',
                                        )}
                                        checked={
                                            current.parcel_replace === true
                                        }
                                        disabled={shipped}
                                        onChange={(value) =>
                                            saveDetails({
                                                parcel_replace: value,
                                            })
                                        }
                                    />
                                </div>

                                <FieldLabel
                                    htmlFor="order-popup-parcel-note"
                                    className="mt-3"
                                >
                                    {t('Note for the courier')}
                                </FieldLabel>
                                <SavedInput
                                    key={`parcel-note-${current.id}`}
                                    id="order-popup-parcel-note"
                                    value={current.parcel_note ?? ''}
                                    placeholder={t('e.g. Call before arriving')}
                                    disabled={shipped}
                                    onSave={(value) =>
                                        saveDetails({
                                            parcel_note: value || null,
                                        })
                                    }
                                />
                                {shipped && (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        {t(
                                            'The parcel is with the courier: these can no longer be changed.',
                                        )}
                                    </p>
                                )}
                            </SideCard>

                            {isAdmin && (
                                <SideCard title={t('Costs & details')}>
                                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                                        <KeyValue
                                            label={t('Delivery')}
                                            value={cost(current.delivery_cost)}
                                        />
                                        <KeyValue
                                            label={t('If returned')}
                                            value={cost(current.returned_cost)}
                                        />
                                        <KeyValue
                                            label={t('If refused')}
                                            value={cost(current.refused_cost)}
                                        />
                                    </dl>
                                    <div className="my-3 h-px bg-border/60" />
                                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                                        <KeyValue
                                            label={t('IP address')}
                                            value={
                                                current.customer_ip_address ??
                                                null
                                            }
                                        />
                                        <KeyValue
                                            label={t('Blacklisted')}
                                            value={
                                                current.is_blacklist_flagged
                                                    ? t('Yes')
                                                    : t('No')
                                            }
                                        />
                                    </dl>
                                </SideCard>
                            )}
                        </aside>
                    </div>
                </div>

                {/* footer · stays put */}
                <footer className="grid flex-none grid-cols-3 gap-2 border-t bg-card px-3 pt-3 pb-5 sm:flex sm:items-center sm:gap-2.5 sm:px-6 sm:py-3.5">
                    <p className="mr-auto hidden text-[13px] text-muted-foreground sm:block">
                        {locked
                            ? t('Delivered orders are closed to changes.')
                            : t('Notes and parcel details save by themselves.')}
                    </p>

                    {!locked && !shipped && (
                        <>
                            {!cancelled && onCancel && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive max-sm:row-start-2 max-sm:rounded-xl max-sm:px-2"
                                    disabled={pendingStatus !== null}
                                    onClick={() => onCancel(current)}
                                >
                                    {t('Cancel order')}
                                </Button>
                            )}
                            <QuickStatus
                                status="no_answer"
                                current={current.confirmation_status}
                                pending={pendingStatus}
                                onPick={applyStatus}
                            />
                            <QuickStatus
                                status="callback"
                                current={current.confirmation_status}
                                pending={pendingStatus}
                                onPick={applyStatus}
                            />
                        </>
                    )}

                    {!locked && readyToShip && onCreateShipment ? (
                        <Button
                            type="button"
                            className="h-[50px] gap-2 text-[15px] font-semibold max-sm:col-span-2 max-sm:row-start-1 max-sm:rounded-xl sm:h-11 sm:px-5 sm:text-sm"
                            onClick={() => onCreateShipment(current)}
                        >
                            <Truck />
                            {t('Create shipment')}
                        </Button>
                    ) : (
                        !locked &&
                        !shipped && (
                            <Button
                                type="button"
                                className="h-[50px] gap-2 bg-[#15803D] text-[15px] font-semibold text-white hover:bg-[#166534] max-sm:col-span-2 max-sm:row-start-1 max-sm:rounded-xl sm:h-11 sm:px-5 sm:text-sm"
                                disabled={pendingStatus !== null}
                                onClick={() => applyStatus('confirmed')}
                            >
                                {pendingStatus === 'confirmed' ? (
                                    <Spinner />
                                ) : (
                                    <Check />
                                )}
                                {t('Confirm order')}
                            </Button>
                        )
                    )}

                    <DialogClose asChild>
                        <Button
                            type="button"
                            variant="secondary"
                            className={cn(
                                'h-[50px] rounded-xl sm:hidden',
                                (locked || shipped) && 'col-span-3',
                            )}
                            aria-label={t('Close')}
                        >
                            <X className="size-5" />
                            {(locked || shipped) && t('Close')}
                        </Button>
                    </DialogClose>
                </footer>
            </DialogContent>
        </Dialog>
    );
}

function initials(name: string | null | undefined): string {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);

    return (
        parts
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() ?? '')
            .join('') || '—'
    );
}

/** "— MAD" until the cost is known. */
function cost(value: string | null | undefined): string {
    return value === null || value === undefined
        ? '— MAD'
        : `${money(value)} MAD`;
}

function SectionLabel({
    className,
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                'text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase',
                className,
            )}
        >
            {children}
        </span>
    );
}

function FieldLabel({
    className,
    htmlFor,
    children,
}: {
    className?: string;
    htmlFor?: string;
    children: React.ReactNode;
}) {
    return (
        <Label
            htmlFor={htmlFor}
            className={cn(
                'mb-1 block text-xs font-medium text-muted-foreground',
                className,
            )}
        >
            {children}
        </Label>
    );
}

function MetaItem({
    icon = false,
    children,
}: {
    icon?: boolean;
    children: React.ReactNode;
}) {
    return (
        <div className={cn(icon && 'inline-flex items-center gap-1.5')}>
            {children}
        </div>
    );
}

function SideCard({
    title,
    aside,
    children,
}: {
    title: string;
    aside?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <section
            aria-label={title}
            className="rounded-[14px] border bg-card p-4"
        >
            <div className="mb-3 flex items-center justify-between gap-2">
                <SectionLabel>{title}</SectionLabel>
                {aside}
            </div>
            {children}
        </section>
    );
}

/** A label and its value on one line; a dash while there is nothing. */
function KeyValue({
    label,
    value,
    children,
}: {
    label: string;
    value?: string | null;
    children?: React.ReactNode;
}) {
    const content = children ?? value;

    return (
        <>
            <dt className="text-muted-foreground">{label}</dt>
            <dd
                className={cn(
                    'min-w-0 text-right break-words tabular-nums',
                    !content && 'text-muted-foreground/70',
                )}
            >
                {content || '—'}
            </dd>
        </>
    );
}

function TotalRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between">
            <dt>{label}</dt>
            <dd className="tabular-nums">{value}</dd>
        </div>
    );
}

function ReasonLine({ label, value }: { label: string; value: string }) {
    return (
        <p className="mt-3 rounded-lg bg-destructive/8 px-3 py-2 text-[13px] text-destructive">
            <span className="font-semibold">{label}:</span> {value}
        </p>
    );
}

function CopyIconButton({ value, label }: { value: string; label: string }) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground"
            aria-label={label}
            onClick={() => {
                void navigator.clipboard?.writeText(value);
                setCopied(true);
                toast.success(t('Copied'));
                setTimeout(() => setCopied(false), 1500);
            }}
        >
            {copied ? (
                <Check className="text-[#16A08E]" />
            ) : (
                <Copy className="size-3.5" />
            )}
        </Button>
    );
}

function HistoryTab({
    value,
    children,
}: {
    value: string;
    children: React.ReactNode;
}) {
    return (
        <TabsTrigger
            value={value}
            className="-mb-px h-[42px] flex-none rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 font-medium text-muted-foreground shadow-none data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none"
        >
            {children}
        </TabsTrigger>
    );
}

function EmptyState({
    icon: Icon,
    title,
    text,
}: {
    icon: typeof Clock;
    title: string;
    text: string;
}) {
    return (
        <div className="flex flex-col items-center gap-1.5 px-5 py-7 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Icon className="size-[18px]" />
            </span>
            <strong className="font-semibold">{title}</strong>
            <p className="max-w-[360px] text-[13px] text-muted-foreground">
                {text}
            </p>
        </div>
    );
}

function TimelineSkeleton() {
    return (
        <div className="space-y-3 p-5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-4 w-56" />
        </div>
    );
}

/** Newest first: the first step is where the order stands now. */
function Timeline({
    steps,
}: {
    steps: {
        id: number;
        title: string;
        meta: string;
        note: string | null;
    }[];
}) {
    return (
        <ol className="space-y-3.5 px-4 py-4 sm:px-5">
            {steps.map((step, index) => (
                <li key={step.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                        <span
                            className={cn(
                                'mt-1 shrink-0 rounded-full',
                                index === 0
                                    ? 'size-2.5 bg-primary ring-4 ring-primary/15'
                                    : 'size-2 border-2 border-muted-foreground/40 bg-background',
                            )}
                        />
                        {index < steps.length - 1 && (
                            <div className="my-1 w-px flex-1 bg-border" />
                        )}
                    </div>
                    <div className="grid min-w-0 flex-1 gap-0.5 pb-0.5 leading-tight">
                        <span
                            className={cn(
                                'text-sm break-words',
                                index === 0
                                    ? 'font-semibold'
                                    : 'font-medium text-muted-foreground',
                            )}
                        >
                            {step.title}
                        </span>
                        {step.meta && (
                            <span className="text-xs text-muted-foreground">
                                {step.meta}
                            </span>
                        )}
                        {step.note && (
                            <p className="mt-1 text-[13px] break-words text-muted-foreground">
                                {step.note}
                            </p>
                        )}
                    </div>
                </li>
            ))}
        </ol>
    );
}

/** One of the two outcomes an agent reaches for most, as its own button. */
function QuickStatus({
    status,
    current,
    pending,
    onPick,
}: {
    status: OrderConfirmationStatus;
    current: OrderConfirmationStatus;
    pending: OrderConfirmationStatus | null;
    onPick: (status: OrderConfirmationStatus) => void;
}) {
    const { t } = useTranslation();

    return (
        <Button
            type="button"
            variant="outline"
            className="h-11 max-sm:row-start-2 max-sm:rounded-xl max-sm:px-2"
            disabled={pending !== null || current === status}
            onClick={() => onPick(status)}
        >
            {pending === status && <Spinner />}
            {t(confirmationStatusLabels[status])}
        </Button>
    );
}

function ParcelCheck({
    label,
    checked,
    disabled,
    onChange,
}: {
    label: string;
    checked: boolean;
    disabled: boolean;
    onChange: (value: boolean) => void;
}) {
    return (
        <label
            className={cn(
                'flex items-center gap-2.5',
                disabled && 'text-muted-foreground',
            )}
        >
            <Checkbox
                checked={checked}
                disabled={disabled}
                onCheckedChange={(value) => onChange(value === true)}
            />
            {label}
        </label>
    );
}

/**
 * A text field that saves when it is left, and only if it changed.
 * Mounted with a `key` per order, so it always starts from that order's
 * own value.
 */
function SavedInput({
    value,
    onSave,
    ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
    value: string;
    onSave: (value: string) => void;
}) {
    const [draft, setDraft] = useState(value);

    return (
        <Input
            {...props}
            value={draft}
            maxLength={255}
            autoComplete="off"
            className="h-12 rounded-xl sm:h-10 sm:rounded-[10px]"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                const next = draft.trim();

                if (next !== value.trim()) {
                    onSave(next);
                }
            }}
            onKeyDown={(event) => {
                if (event.key === 'Enter') {
                    event.currentTarget.blur();
                }
            }}
        />
    );
}

function SavedTextarea({
    value,
    onSave,
    ...props
}: Omit<React.ComponentProps<typeof Textarea>, 'value' | 'onChange'> & {
    value: string;
    onSave: (value: string) => void;
}) {
    const [draft, setDraft] = useState(value);

    return (
        <Textarea
            {...props}
            rows={2}
            value={draft}
            maxLength={2000}
            className="min-h-[72px] rounded-[10px]"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                const next = draft.trim();

                if (next !== value.trim()) {
                    onSave(next);
                }
            }}
        />
    );
}
