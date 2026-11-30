import { Link, router } from '@inertiajs/react';
import {
    Check,
    ChevronDown,
    Copy,
    Loader2,
    MapPin,
    Truck,
    User,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import OrderController from '@/actions/App/Http/Controllers/Orders/OrderController';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { confirmationStatusLabels } from '@/lib/order-status';
import { cn } from '@/lib/utils';
import { create as createDeliveryCourier } from '@/routes/delivery-couriers';
import orderDeliveryAccounts from '@/routes/orders/delivery-accounts';
import type { Order, OrderItem } from '@/types';
import type { DeliveryAccount } from '@/types/delivery';

export type DeliveryGuyOption = {
    id: number;
    name: string;
    delivery_city: string | null;
};

type City = { id: number; name: string };

/** The "Send with" entry for the business's own delivery guys. */
const OWN_DELIVERY = 'own';
/** Remembers the last way a parcel was sent, on this browser. */
const LAST_USED_KEY = 'ef_last_delivery';
/** Rows drawn in the city list: the full list can hold 1,500. */
const CITY_ROWS = 60;
const NATURE_SUGGESTIONS = ['Clothing', 'Cosmetics', 'Accessories', 'Shoes'];

const money = (value: string | number | null | undefined) =>
    Number(value ?? 0).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

/** "Aït Melloul" and "ait-melloul" are the same city. */
const cityKey = (name: string) =>
    name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

const initials = (name: string) =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => word[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

function readLastUsed(): string | null {
    try {
        return window.localStorage.getItem(LAST_USED_KEY);
    } catch {
        return null;
    }
}

function csrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/**
 * Sends a confirmed order to delivery: a courier account and one of its
 * cities, or one of the business's own delivery guys.
 *
 * The parcel is sent as a plain request, not an Inertia visit, so a
 * courier's refusal lands in this window with everything the user typed
 * still in place.
 */
export function CreateShipmentDialog({
    open,
    onOpenChange,
    order,
    deliveryAccounts,
    deliveryGuys,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    order: Order | null;
    deliveryAccounts: DeliveryAccount[];
    /** Own delivery: the business's delivery guys, each with his city. */
    deliveryGuys: DeliveryGuyOption[];
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);

    if (!order) {
        return null;
    }

    const canDeliver = deliveryAccounts.length + deliveryGuys.length > 0;

    return (
        <Dialog
            open={open}
            // The courier is answering: closing now would hide whether the
            // parcel was created.
            onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}
        >
            <DialogContent
                showCloseButton={false}
                aria-describedby={undefined}
                className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(90vh,820px)] sm:max-w-[720px] sm:rounded-2xl"
            >
                <header className="flex flex-none items-center gap-3 border-b px-4 py-3.5 sm:px-5">
                    <span className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Truck className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                        <DialogTitle className="text-lg leading-tight font-bold">
                            {t('Create shipment')}
                        </DialogTitle>
                        <p className="truncate text-[13px] text-muted-foreground">
                            {[
                                order.reference ?? `#${order.id}`,
                                t(
                                    confirmationStatusLabels[
                                        order.confirmation_status
                                    ],
                                ),
                                order.customer_name,
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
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

                {canDeliver ? (
                    <ShipmentForm
                        // A new order starts from a clean form.
                        key={order.id}
                        order={order}
                        deliveryAccounts={deliveryAccounts}
                        deliveryGuys={deliveryGuys}
                        onBusyChange={setBusy}
                        onClose={() => onOpenChange(false)}
                    />
                ) : (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 bg-muted/40 px-6 py-8 text-center">
                        <span className="flex size-16 items-center justify-center rounded-[20px] bg-primary/10 text-primary">
                            <Truck className="size-7" aria-hidden />
                        </span>
                        <h3 className="mt-1.5 text-lg font-semibold">
                            {t('No way to deliver yet')}
                        </h3>
                        <p className="max-w-[340px] text-sm text-muted-foreground">
                            {t(
                                'Connect a delivery courier, or add a delivery guy in Team, before you can create shipments.',
                            )}
                        </p>
                        <Button asChild className="mt-2.5 h-11 px-5">
                            <Link href={createDeliveryCourier()}>
                                {t('Connect a courier')}
                            </Link>
                        </Button>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}

function ShipmentForm({
    order,
    deliveryAccounts,
    deliveryGuys,
    onBusyChange,
    onClose,
}: {
    order: Order;
    deliveryAccounts: DeliveryAccount[];
    deliveryGuys: DeliveryGuyOption[];
    onBusyChange: (busy: boolean) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();

    const [name, setName] = useState(order.customer_name ?? '');
    const [phone, setPhone] = useState(order.customer_phone ?? '');
    const [address, setAddress] = useState(order.customer_address ?? '');
    const [amount, setAmount] = useState(String(order.total_amount ?? ''));
    const [nature, setNature] = useState(order.parcel_nature ?? '');
    const [note, setNote] = useState(order.parcel_note ?? '');
    const [parcelOpen, setParcelOpen] = useState(order.parcel_open === true);
    const [parcelFragile, setParcelFragile] = useState(
        order.parcel_fragile === true,
    );
    const [parcelReplace, setParcelReplace] = useState(
        order.parcel_replace === true,
    );

    // The last way used on this browser, when it still exists; else the
    // default account, else whatever comes first.
    const [lastUsed] = useState(readLastUsed);
    const [selected, setSelected] = useState<string>(() => {
        const ids = deliveryAccounts.map((account) => String(account.id));

        if (lastUsed && ids.includes(lastUsed)) {
            return lastUsed;
        }

        if (lastUsed === OWN_DELIVERY && deliveryGuys.length > 0) {
            return OWN_DELIVERY;
        }

        const preferred =
            deliveryAccounts.find((account) => account.is_default) ??
            deliveryAccounts[0];

        return preferred ? String(preferred.id) : OWN_DELIVERY;
    });
    const [pickerOpen, setPickerOpen] = useState(false);

    const own = selected === OWN_DELIVERY;
    const account = own
        ? null
        : (deliveryAccounts.find((entry) => String(entry.id) === selected) ??
          null);

    // --- city (courier) -------------------------------------------------
    const [cityLists, setCityLists] = useState<Record<string, City[]>>({});
    const [cityFailed, setCityFailed] = useState<string | null>(null);
    const [cityRetry, setCityRetry] = useState(0);
    const [cityId, setCityId] = useState<number | null>(null);
    const [cityEditing, setCityEditing] = useState(false);
    const [cityQuery, setCityQuery] = useState('');
    const cities = account ? cityLists[selected] : undefined;
    const loadingCities =
        account !== null && cities === undefined && cityFailed !== selected;

    useEffect(() => {
        if (!account || cityLists[selected] !== undefined) {
            return;
        }

        let cancelled = false;

        fetch(orderDeliveryAccounts.cities(account.id).url, {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error('cities');
                }

                return response.json() as Promise<{ cities: City[] }>;
            })
            .then((data) => {
                if (cancelled) {
                    return;
                }

                setCityLists((lists) => ({
                    ...lists,
                    [selected]: data.cities,
                }));

                // The city written on the order is plain text: pick the
                // same one from the courier's list when it is there.
                const wanted = cityKey(order.customer_city ?? '');
                const match =
                    wanted === ''
                        ? undefined
                        : data.cities.find(
                              (city) => cityKey(city.name) === wanted,
                          );

                setCityId(match ? match.id : null);
            })
            .catch(() => {
                if (!cancelled) {
                    setCityFailed(selected);
                }
            });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected, cityRetry]);

    const city = cities?.find((entry) => entry.id === cityId) ?? null;
    const cityChosen = city !== null && !cityEditing;

    const visibleCities = useMemo(() => {
        const needle = cityKey(cityQuery);
        const list = cities ?? [];

        return (
            needle === ''
                ? list
                : list.filter((entry) => cityKey(entry.name).includes(needle))
        ).slice(0, CITY_ROWS);
    }, [cities, cityQuery]);

    // --- delivery price for the chosen city ------------------------------
    const priceKey = account && city ? `${account.id}:${city.id}` : null;
    const [prices, setPrices] = useState<Record<string, number | null>>({});
    const price = priceKey ? prices[priceKey] : undefined;

    useEffect(() => {
        if (!account || !city || priceKey === null || priceKey in prices) {
            return;
        }

        let cancelled = false;

        fetch(
            orderDeliveryAccounts.price(account.id, {
                query: { city_id: city.id },
            }).url,
            {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            },
        )
            .then((response) =>
                response.ok ? response.json() : { price: null },
            )
            .then((data: { price: number | null }) => {
                if (!cancelled) {
                    setPrices((known) => ({
                        ...known,
                        [priceKey]: data.price,
                    }));
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [priceKey]);

    // --- delivery guy (own delivery) --------------------------------------
    const [guyId, setGuyId] = useState<number | null>(
        deliveryGuys.length === 1 ? deliveryGuys[0].id : null,
    );
    const [guyEditing, setGuyEditing] = useState(false);
    const [guyQuery, setGuyQuery] = useState('');
    const guy = deliveryGuys.find((entry) => entry.id === guyId) ?? null;
    const guyChosen = guy !== null && !guyEditing;
    const visibleGuys = deliveryGuys.filter((entry) =>
        `${entry.name} ${entry.delivery_city ?? ''}`
            .toLowerCase()
            .includes(guyQuery.trim().toLowerCase()),
    );

    // --- products: the list rows carry none, the full order does ----------
    const [items, setItems] = useState<OrderItem[] | null>(order.items ?? null);

    useEffect(() => {
        if (order.items) {
            return;
        }

        let cancelled = false;

        fetch(OrderController.show.url(order.id), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { order: Order } | null) => {
                if (!cancelled) {
                    setItems(data?.order.items ?? []);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setItems([]);
                }
            });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [order.id]);

    // --- sending -----------------------------------------------------------
    const [submitting, setSubmitting] = useState(false);
    const [failure, setFailure] = useState<{
        message: string;
        reason: string | null;
    } | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [created, setCreated] = useState<{ tracking: string | null } | null>(
        null,
    );
    const locked = submitting || created !== null;

    const via = own
        ? (guy?.name ?? t('your delivery guy'))
        : (account?.courier?.name ?? account?.label ?? '');

    const phoneOk = phone.replace(/\D/g, '').length >= 9;
    const nameOk = name.trim() !== '';
    const addressOk = address.trim() !== '';
    const amountOk = amount.trim() !== '' && Number(amount) >= 0;
    const placeOk = own ? guyChosen : cityChosen;
    const ready = nameOk && phoneOk && addressOk && amountOk && placeOk;

    let summary = t('Choose how to deliver');
    let summaryTone: 'idle' | 'ok' | 'bad' = 'idle';

    if (own) {
        summary = guyChosen
            ? `${t('Own delivery')} → ${guy.name}`
            : t('Now choose a delivery guy');
    } else if (account) {
        summary = loadingCities
            ? t('Loading cities…')
            : cityChosen
              ? `${via} → ${city.name}${
                    typeof price === 'number'
                        ? ` · ${t('delivery')} ${money(price)} MAD`
                        : ''
                }`
              : t('Now choose the city');
    }

    if (!nameOk) {
        summary = t('Add the customer name to continue');
        summaryTone = 'bad';
    } else if (!phoneOk) {
        summary = t('Fix the phone number to continue');
        summaryTone = 'bad';
    } else if (!addressOk) {
        summary = t('Add the address to continue');
        summaryTone = 'bad';
    } else if (!amountOk) {
        summary = t('Enter the cash to collect to continue');
        summaryTone = 'bad';
    } else if (ready) {
        summaryTone = 'ok';
    }

    if (created) {
        summary = t('Submitted to courier');
        summaryTone = 'ok';
    }

    const choose = (value: string) => {
        setSelected(value);
        setPickerOpen(false);
        setCityId(null);
        setCityEditing(false);
        setCityQuery('');
        setCityFailed(null);
        setGuyEditing(false);
        setGuyQuery('');
        setFailure(null);

        // A list already loaded for this courier: match the city again.
        const known = cityLists[value];

        if (known) {
            const wanted = cityKey(order.customer_city ?? '');
            const match = known.find((entry) => cityKey(entry.name) === wanted);

            setCityId(wanted !== '' && match ? match.id : null);
        }
    };

    const submit = async () => {
        if (!ready || submitting) {
            return;
        }

        setSubmitting(true);
        onBusyChange(true);
        setFailure(null);
        setFieldErrors({});

        try {
            const response = await fetch(
                OrderController.createShipment.url(order.id),
                {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-XSRF-TOKEN': csrfToken(),
                    },
                    body: JSON.stringify({
                        delivery_account_id: own ? null : account?.id,
                        delivery_guy_id: own ? guy?.id : null,
                        city_id: own ? null : city?.id,
                        customer_name: name.trim(),
                        customer_phone: phone.trim(),
                        customer_address: address.trim(),
                        total_amount: amount,
                        parcel_nature: nature.trim() || null,
                        parcel_note: note.trim() || null,
                        parcel_open: parcelOpen,
                        parcel_fragile: parcelFragile,
                        parcel_replace: parcelReplace,
                    }),
                },
            );

            if (response.ok) {
                const data = (await response.json()) as {
                    tracking_number: string | null;
                };

                try {
                    window.localStorage.setItem(LAST_USED_KEY, selected);
                } catch {
                    // Private mode: the next popup just starts unselected.
                }

                setCreated({ tracking: data.tracking_number });
                // The lists behind the popup now show the shipped order.
                router.reload();

                return;
            }

            if (response.status === 419) {
                setFailure({
                    message: t(
                        'Your session expired. Reload the page and sign in again.',
                    ),
                    reason: null,
                });

                return;
            }

            const body = (await response.json().catch(() => ({}))) as {
                message?: string;
                reason?: string | null;
                errors?: Record<string, string[]>;
            };

            if (body.errors) {
                setFieldErrors(
                    Object.fromEntries(
                        Object.entries(body.errors).map(([field, lines]) => [
                            field,
                            lines[0],
                        ]),
                    ),
                );
            }

            setFailure({
                message: body.errors
                    ? t('Some details need fixing.')
                    : (body.message ?? t('The shipment was not created.')),
                reason: body.reason ?? null,
            });
        } catch {
            setFailure({
                message: t('No connection. The shipment was not created.'),
                reason: null,
            });
        } finally {
            setSubmitting(false);
            onBusyChange(false);
        }
    };

    return (
        <>
            <div className="flex min-h-0 flex-1 flex-col gap-[22px] overflow-y-auto bg-muted/40 px-4 py-[18px] sm:px-5">
                {submitting && (
                    <div
                        role="status"
                        className="flex items-center gap-3 rounded-xl bg-primary/10 px-3.5 py-3 text-primary"
                    >
                        <Loader2 className="size-[18px] flex-none animate-spin" />
                        <div>
                            <p className="font-bold">
                                {t('Sending to :courier…', { courier: via })}
                            </p>
                            <p className="text-[13px] opacity-85">
                                {t(
                                    'The courier usually answers in 1 to 5 seconds. Keep this window open.',
                                )}
                            </p>
                        </div>
                    </div>
                )}

                {failure && !submitting && (
                    <div
                        role="alert"
                        className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-destructive-text"
                    >
                        <p className="font-bold">{failure.message}</p>
                        {failure.reason && (
                            <p className="mt-0.5 text-[13px]">
                                {t(':courier says: “:reason”', {
                                    courier: via,
                                    reason: failure.reason,
                                })}
                            </p>
                        )}
                        <p className="mt-1.5 text-[13px] text-foreground/80">
                            {t(
                                'Your details are kept. Fix them, then press Retry.',
                            )}
                        </p>
                    </div>
                )}

                {created ? (
                    <div
                        role="status"
                        className="flex items-start gap-3.5 rounded-[14px] border border-success/30 bg-success/10 p-[18px]"
                    >
                        <span className="flex size-10 flex-none items-center justify-center rounded-full bg-success text-success-foreground">
                            <Check className="size-5" strokeWidth={2.6} />
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-base font-bold text-success-text">
                                {t('Shipment created')}
                            </p>
                            <p className="mt-0.5 text-[13px] text-foreground/80">
                                {own
                                    ? t(
                                          'The parcel is with :name. The order moved to Submitted to courier.',
                                          { name: via },
                                      )
                                    : t(
                                          ':courier accepted the parcel. The order moved to Submitted to courier.',
                                          { courier: via },
                                      )}
                            </p>
                            {created.tracking && (
                                <button
                                    type="button"
                                    className="mt-2.5 inline-flex min-h-9 items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-[13px] hover:bg-accent"
                                    onClick={() => {
                                        navigator.clipboard
                                            ?.writeText(created.tracking ?? '')
                                            .then(() =>
                                                toast.success(t('Copied')),
                                            )
                                            .catch(() => undefined);
                                    }}
                                >
                                    <span className="text-muted-foreground">
                                        {t('Tracking')}
                                    </span>
                                    <strong className="font-mono tabular-nums">
                                        {created.tracking}
                                    </strong>
                                    <Copy
                                        className="size-3.5 text-muted-foreground"
                                        aria-label={t('Copy')}
                                    />
                                </button>
                            )}
                        </div>
                    </div>
                ) : (
                    <fieldset
                        disabled={submitting}
                        className="flex min-w-0 flex-col gap-[22px]"
                    >
                        {/* customer */}
                        <section>
                            <SectionTitle>{t('Customer')}</SectionTitle>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field
                                    id="ship-name"
                                    label={t('Name')}
                                    error={
                                        fieldErrors.customer_name ??
                                        (nameOk
                                            ? undefined
                                            : t('The name is required'))
                                    }
                                >
                                    <Input
                                        id="ship-name"
                                        value={name}
                                        onChange={(event) =>
                                            setName(event.target.value)
                                        }
                                        aria-invalid={!nameOk}
                                        className="h-11 rounded-[10px] bg-card"
                                    />
                                </Field>
                                <Field
                                    id="ship-phone"
                                    label={t('Phone')}
                                    error={
                                        fieldErrors.customer_phone ??
                                        (phoneOk
                                            ? undefined
                                            : t(
                                                  'Enter a full phone number, e.g. 06 12 34 56 78',
                                              ))
                                    }
                                >
                                    <Input
                                        id="ship-phone"
                                        inputMode="tel"
                                        value={phone}
                                        onChange={(event) =>
                                            setPhone(event.target.value)
                                        }
                                        aria-invalid={!phoneOk}
                                        className="h-11 rounded-[10px] bg-card tabular-nums"
                                    />
                                </Field>
                                <Field
                                    id="ship-address"
                                    label={t('Address')}
                                    className="sm:col-span-2"
                                    error={
                                        fieldErrors.customer_address ??
                                        (addressOk
                                            ? undefined
                                            : t('The address is required'))
                                    }
                                >
                                    <Textarea
                                        id="ship-address"
                                        rows={2}
                                        value={address}
                                        onChange={(event) =>
                                            setAddress(event.target.value)
                                        }
                                        aria-invalid={!addressOk}
                                        className="min-h-[64px] rounded-[10px] bg-card"
                                    />
                                </Field>
                            </div>
                        </section>

                        {/* what is in the parcel */}
                        <section>
                            <SectionTitle>
                                {t('What you are sending')}
                            </SectionTitle>
                            <div className="overflow-hidden rounded-xl border bg-card">
                                {items === null ? (
                                    <div className="space-y-2 p-3.5">
                                        <Skeleton className="h-4 w-52" />
                                        <Skeleton className="h-3 w-32" />
                                    </div>
                                ) : items.length === 0 ? (
                                    <p className="px-3.5 py-3 text-[13px] text-muted-foreground">
                                        {t('No products on this order.')}
                                    </p>
                                ) : (
                                    <ul>
                                        {items.map((item) => (
                                            <li
                                                key={item.id}
                                                className="flex items-center gap-3 border-b px-3.5 py-3 last:border-0"
                                            >
                                                <Avatar className="size-11 flex-none rounded-[10px]">
                                                    <AvatarImage
                                                        src={
                                                            item.product
                                                                ?.thumbnail ??
                                                            undefined
                                                        }
                                                        alt=""
                                                        className="object-cover"
                                                    />
                                                    <AvatarFallback className="rounded-[10px] bg-primary/10 text-xs text-primary">
                                                        {item.product_name_snapshot
                                                            .slice(0, 2)
                                                            .toUpperCase()}
                                                    </AvatarFallback>
                                                </Avatar>
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate font-semibold">
                                                        {
                                                            item.product_name_snapshot
                                                        }
                                                    </p>
                                                    {item.sku_snapshot && (
                                                        <p className="truncate text-xs text-muted-foreground">
                                                            {t('SKU')}{' '}
                                                            {item.sku_snapshot}
                                                        </p>
                                                    )}
                                                </div>
                                                <div className="text-right">
                                                    <p className="font-bold">
                                                        × {item.quantity}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground tabular-nums">
                                                        {money(item.unit_price)}
                                                    </p>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                <div className="flex items-center gap-3 border-t bg-muted/40 px-3.5 py-3">
                                    <Label
                                        htmlFor="ship-amount"
                                        className="flex-1 font-semibold"
                                    >
                                        {t('Cash to collect')}
                                    </Label>
                                    <Input
                                        id="ship-amount"
                                        inputMode="decimal"
                                        value={amount}
                                        onChange={(event) =>
                                            setAmount(
                                                event.target.value.replace(
                                                    ',',
                                                    '.',
                                                ),
                                            )
                                        }
                                        aria-invalid={!amountOk}
                                        className="h-11 w-[120px] rounded-[10px] bg-card text-right text-base font-bold tabular-nums"
                                    />
                                    <span className="font-semibold text-muted-foreground">
                                        MAD
                                    </span>
                                </div>
                            </div>
                            {fieldErrors.total_amount && (
                                <FieldError>
                                    {fieldErrors.total_amount}
                                </FieldError>
                            )}
                        </section>

                        {/* send with */}
                        <section>
                            <SectionTitle>{t('Send with')}</SectionTitle>
                            <Popover
                                open={pickerOpen}
                                onOpenChange={setPickerOpen}
                            >
                                <PopoverTrigger asChild>
                                    <button
                                        type="button"
                                        aria-haspopup="listbox"
                                        aria-expanded={pickerOpen}
                                        className="flex min-h-[60px] w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 aria-expanded:border-primary"
                                    >
                                        <ChoiceBadge
                                            logo={account?.courier?.logo}
                                            label={
                                                own
                                                    ? t('Own delivery')
                                                    : (account?.courier?.name ??
                                                      '?')
                                            }
                                            own={own}
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-semibold">
                                                {own
                                                    ? t('Own delivery')
                                                    : (account?.courier?.name ??
                                                      account?.label ??
                                                      t(
                                                          'Choose a courier or Own delivery',
                                                      ))}
                                            </span>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                {own
                                                    ? t('Your delivery guys')
                                                    : account
                                                      ? `${t('Courier')} · ${account.label}`
                                                      : ''}
                                            </span>
                                        </span>
                                        {selected === lastUsed && (
                                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-primary">
                                                {t('Last used')}
                                            </span>
                                        )}
                                        <ChevronDown
                                            className="size-[18px] flex-none text-muted-foreground"
                                            aria-hidden
                                        />
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent
                                    align="start"
                                    className="w-(--radix-popover-trigger-width) rounded-xl p-0"
                                >
                                    <Command>
                                        <CommandInput
                                            placeholder={t('Search a courier')}
                                        />
                                        <CommandList className="max-h-[280px]">
                                            <CommandEmpty>
                                                {t('Nothing matches.')}
                                            </CommandEmpty>
                                            {deliveryAccounts.length > 0 && (
                                                <CommandGroup
                                                    heading={`${t('Couriers')} · ${deliveryAccounts.length}`}
                                                >
                                                    {deliveryAccounts.map(
                                                        (entry) => (
                                                            <CommandItem
                                                                key={entry.id}
                                                                value={`${entry.courier?.name ?? ''} ${entry.label} ${entry.id}`}
                                                                className="min-h-[52px] gap-3"
                                                                onSelect={() =>
                                                                    choose(
                                                                        String(
                                                                            entry.id,
                                                                        ),
                                                                    )
                                                                }
                                                            >
                                                                <ChoiceBadge
                                                                    small
                                                                    logo={
                                                                        entry
                                                                            .courier
                                                                            ?.logo
                                                                    }
                                                                    label={
                                                                        entry
                                                                            .courier
                                                                            ?.name ??
                                                                        entry.label
                                                                    }
                                                                />
                                                                <span className="min-w-0 flex-1">
                                                                    <span className="block truncate font-semibold">
                                                                        {entry
                                                                            .courier
                                                                            ?.name ??
                                                                            entry.label}
                                                                    </span>
                                                                    <span className="block truncate text-xs text-muted-foreground">
                                                                        {
                                                                            entry.label
                                                                        }
                                                                        {String(
                                                                            entry.id,
                                                                        ) ===
                                                                            lastUsed &&
                                                                            ` · ${t('Last used')}`}
                                                                    </span>
                                                                </span>
                                                                <Check
                                                                    className={cn(
                                                                        'size-4',
                                                                        String(
                                                                            entry.id,
                                                                        ) !==
                                                                            selected &&
                                                                            'opacity-0',
                                                                    )}
                                                                />
                                                            </CommandItem>
                                                        ),
                                                    )}
                                                </CommandGroup>
                                            )}
                                            {deliveryGuys.length > 0 && (
                                                <CommandGroup
                                                    heading={t(
                                                        'Or deliver yourself',
                                                    )}
                                                >
                                                    <CommandItem
                                                        value={`${t('Own delivery')} own`}
                                                        className="min-h-[52px] gap-3"
                                                        onSelect={() =>
                                                            choose(OWN_DELIVERY)
                                                        }
                                                    >
                                                        <ChoiceBadge
                                                            small
                                                            own
                                                            label={t(
                                                                'Own delivery',
                                                            )}
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block font-semibold">
                                                                {t(
                                                                    'Own delivery',
                                                                )}
                                                            </span>
                                                            <span className="block text-xs text-muted-foreground">
                                                                {t(
                                                                    'Your delivery guys',
                                                                )}{' '}
                                                                ·{' '}
                                                                {
                                                                    deliveryGuys.length
                                                                }
                                                            </span>
                                                        </span>
                                                        <Check
                                                            className={cn(
                                                                'size-4',
                                                                !own &&
                                                                    'opacity-0',
                                                            )}
                                                        />
                                                    </CommandItem>
                                                </CommandGroup>
                                            )}
                                        </CommandList>
                                    </Command>
                                </PopoverContent>
                            </Popover>

                            {/* city, for a courier */}
                            {account && loadingCities && (
                                <div className="mt-3.5" role="status">
                                    <FieldLabel>{t('City')}</FieldLabel>
                                    <div className="flex items-center gap-2.5 rounded-xl border bg-card px-3.5 py-3 text-muted-foreground">
                                        <Loader2 className="size-[18px] animate-spin" />
                                        {t('Loading :courier cities…', {
                                            courier: via,
                                        })}
                                    </div>
                                </div>
                            )}

                            {account && cityFailed === selected && (
                                <div
                                    className="mt-3.5 flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[13px] text-destructive-text"
                                    role="alert"
                                >
                                    <span className="flex-1">
                                        {t(
                                            'The city list did not load. Check your connection.',
                                        )}
                                    </span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setCityFailed(null);
                                            setCityRetry((count) => count + 1);
                                        }}
                                    >
                                        {t('Retry')}
                                    </Button>
                                </div>
                            )}

                            {account && cities && cityChosen && (
                                <div className="mt-3.5">
                                    <FieldLabel>{t('City')}</FieldLabel>
                                    <PickedCard
                                        icon={
                                            <MapPin className="size-[18px]" />
                                        }
                                        title={city.name}
                                        onChange={() => {
                                            setCityEditing(true);
                                            setCityQuery('');
                                        }}
                                    />
                                    {typeof price === 'number' && (
                                        <p className="mt-2 flex justify-between text-[13px] text-foreground/80">
                                            <span>
                                                {t('Delivery price to :city', {
                                                    city: city.name,
                                                })}
                                            </span>
                                            <strong className="tabular-nums">
                                                {money(price)} MAD
                                            </strong>
                                        </p>
                                    )}
                                </div>
                            )}

                            {account && cities && !cityChosen && (
                                <div className="mt-3.5">
                                    <FieldLabel htmlFor="ship-city">
                                        {t('City')}{' '}
                                        <span className="font-normal text-muted-foreground">
                                            ·{' '}
                                            {t(':courier list', {
                                                courier: via,
                                            })}
                                        </span>
                                    </FieldLabel>
                                    {order.customer_city &&
                                        city === null &&
                                        cityQuery === '' && (
                                            <p className="mb-2 text-[13px] text-warning-text">
                                                {t(
                                                    '“:city” is not in this list. Pick the closest one.',
                                                    {
                                                        city: order.customer_city,
                                                    },
                                                )}
                                            </p>
                                        )}
                                    <Input
                                        id="ship-city"
                                        value={cityQuery}
                                        onChange={(event) =>
                                            setCityQuery(event.target.value)
                                        }
                                        placeholder={t(
                                            'Search a city, e.g. casa',
                                        )}
                                        autoComplete="off"
                                        className="h-11 rounded-[10px] bg-card"
                                    />
                                    {visibleCities.length > 0 ? (
                                        <ul
                                            role="listbox"
                                            aria-label={t('City')}
                                            className="mt-2 max-h-[200px] overflow-y-auto rounded-xl border bg-card"
                                        >
                                            {visibleCities.map((entry) => (
                                                <li
                                                    key={entry.id}
                                                    role="option"
                                                    aria-selected={
                                                        entry.id === cityId
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        className="flex min-h-11 w-full items-center border-b px-3.5 text-left font-medium last:border-0 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                                                        onClick={() => {
                                                            setCityId(entry.id);
                                                            setCityEditing(
                                                                false,
                                                            );
                                                        }}
                                                    >
                                                        {entry.name}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <div className="mt-2 rounded-xl border border-dashed bg-card px-3.5 py-4 text-center text-[13px] text-muted-foreground">
                                            <p className="font-semibold text-foreground">
                                                {t('No city matches “:query”', {
                                                    query: cityQuery,
                                                })}
                                            </p>
                                            <p>
                                                {t(
                                                    'Try fewer letters, or the French spelling.',
                                                )}
                                            </p>
                                        </div>
                                    )}
                                    {fieldErrors.city_id && (
                                        <FieldError>
                                            {fieldErrors.city_id}
                                        </FieldError>
                                    )}
                                </div>
                            )}

                            {/* delivery guy, for own delivery */}
                            {own && guyChosen && (
                                <div className="mt-3.5">
                                    <FieldLabel>{t('Delivery guy')}</FieldLabel>
                                    <PickedCard
                                        icon={<User className="size-[18px]" />}
                                        title={guy.name}
                                        meta={
                                            guy.delivery_city
                                                ? `${t('Own delivery')} · ${guy.delivery_city}`
                                                : t('Own delivery')
                                        }
                                        onChange={
                                            deliveryGuys.length > 1
                                                ? () => {
                                                      setGuyEditing(true);
                                                      setGuyQuery('');
                                                  }
                                                : undefined
                                        }
                                    />
                                </div>
                            )}

                            {own && !guyChosen && (
                                <div className="mt-3.5">
                                    <FieldLabel htmlFor="ship-guy">
                                        {t('Delivery guy')}
                                    </FieldLabel>
                                    {deliveryGuys.length > 6 && (
                                        <Input
                                            id="ship-guy"
                                            value={guyQuery}
                                            onChange={(event) =>
                                                setGuyQuery(event.target.value)
                                            }
                                            placeholder={t(
                                                'Search a delivery guy',
                                            )}
                                            autoComplete="off"
                                            className="mb-2 h-11 rounded-[10px] bg-card"
                                        />
                                    )}
                                    {visibleGuys.length > 0 ? (
                                        <ul
                                            role="listbox"
                                            aria-label={t('Delivery guy')}
                                            className="max-h-[232px] overflow-y-auto rounded-xl border bg-card"
                                        >
                                            {visibleGuys.map((entry) => (
                                                <li
                                                    key={entry.id}
                                                    role="option"
                                                    aria-selected={
                                                        entry.id === guyId
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        className="flex min-h-14 w-full items-center gap-3 border-b px-3.5 text-left last:border-0 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                                                        onClick={() => {
                                                            setGuyId(entry.id);
                                                            setGuyEditing(
                                                                false,
                                                            );
                                                        }}
                                                    >
                                                        <span className="flex size-[30px] flex-none items-center justify-center rounded-full border bg-muted text-xs font-bold">
                                                            {initials(
                                                                entry.name,
                                                            )}
                                                        </span>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate font-semibold">
                                                                {entry.name}
                                                            </span>
                                                            {entry.delivery_city && (
                                                                <span className="block truncate text-xs text-muted-foreground">
                                                                    {
                                                                        entry.delivery_city
                                                                    }
                                                                </span>
                                                            )}
                                                        </span>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="rounded-xl border border-dashed bg-card px-3.5 py-4 text-center text-[13px] text-muted-foreground">
                                            {t(
                                                'No delivery guy matches “:query”',
                                                { query: guyQuery },
                                            )}
                                        </p>
                                    )}
                                    {fieldErrors.delivery_guy_id && (
                                        <FieldError>
                                            {fieldErrors.delivery_guy_id}
                                        </FieldError>
                                    )}
                                </div>
                            )}
                        </section>

                        {/* parcel options */}
                        <section>
                            <SectionTitle>
                                {t('Parcel options')}{' '}
                                <span className="font-medium tracking-normal text-muted-foreground/80 normal-case">
                                    · {t('optional')}
                                </span>
                            </SectionTitle>
                            <FieldLabel htmlFor="ship-nature">
                                {t('Nature of goods')}
                            </FieldLabel>
                            <Input
                                id="ship-nature"
                                value={nature}
                                maxLength={255}
                                onChange={(event) =>
                                    setNature(event.target.value)
                                }
                                placeholder={t('e.g. Clothing')}
                                className="h-11 rounded-[10px] bg-card"
                            />
                            <div className="mt-2 mb-3.5 flex flex-wrap gap-1.5">
                                {NATURE_SUGGESTIONS.map((suggestion) => (
                                    <button
                                        key={suggestion}
                                        type="button"
                                        className="h-8 rounded-full border bg-card px-3 text-[13px] font-medium text-foreground/80 hover:border-primary/40"
                                        onClick={() => setNature(t(suggestion))}
                                    >
                                        {t(suggestion)}
                                    </button>
                                ))}
                            </div>
                            <div className="overflow-hidden rounded-xl border bg-card">
                                <SwitchRow
                                    title={t('Allow opening')}
                                    hint={t(
                                        'The customer can check before paying',
                                    )}
                                    checked={parcelOpen}
                                    onChange={setParcelOpen}
                                />
                                <SwitchRow
                                    title={t('Fragile')}
                                    hint={t('The courier handles it with care')}
                                    checked={parcelFragile}
                                    onChange={setParcelFragile}
                                />
                                <SwitchRow
                                    title={t('Exchange')}
                                    hint={t(
                                        'This parcel replaces an older one',
                                    )}
                                    checked={parcelReplace}
                                    onChange={setParcelReplace}
                                />
                            </div>
                            <FieldLabel htmlFor="ship-note" className="mt-3.5">
                                {t('Note for the courier')}
                            </FieldLabel>
                            <Input
                                id="ship-note"
                                value={note}
                                maxLength={255}
                                onChange={(event) =>
                                    setNote(event.target.value)
                                }
                                placeholder={t('e.g. Call before arriving')}
                                className="h-11 rounded-[10px] bg-card"
                            />
                        </section>
                    </fieldset>
                )}
            </div>

            <footer className="flex flex-none flex-wrap items-center gap-x-3.5 gap-y-2.5 border-t bg-card px-4 pt-3 pb-4 sm:px-5">
                <div className="min-w-0 flex-[1_1_220px]">
                    <p className="font-bold tabular-nums">
                        {money(amount)} MAD{' '}
                        <span className="font-medium text-muted-foreground">
                            {t('to collect')}
                        </span>
                    </p>
                    <p
                        aria-live="polite"
                        className={cn(
                            'truncate text-xs',
                            summaryTone === 'ok' && 'text-success-text',
                            summaryTone === 'bad' && 'text-destructive-text',
                            summaryTone === 'idle' && 'text-muted-foreground',
                        )}
                    >
                        {summary}
                    </p>
                </div>
                <div className="flex flex-[1_1_100%] gap-2.5 sm:flex-none">
                    {created ? (
                        <Button
                            type="button"
                            className="h-[46px] flex-1 rounded-xl px-6 font-bold sm:flex-none"
                            onClick={onClose}
                        >
                            {t('Close')}
                        </Button>
                    ) : (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-[46px] flex-1 rounded-xl px-[18px] font-semibold sm:flex-none"
                                disabled={submitting}
                                onClick={onClose}
                            >
                                {t('Cancel')}
                            </Button>
                            <Button
                                type="button"
                                className="h-[46px] flex-[2] rounded-xl px-5 font-bold sm:min-w-[170px] sm:flex-none"
                                disabled={!ready || locked}
                                onClick={() => void submit()}
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="animate-spin" />
                                        {t('Sending…')}
                                    </>
                                ) : failure ? (
                                    t('Retry')
                                ) : (
                                    t('Create shipment')
                                )}
                            </Button>
                        </>
                    )}
                </div>
            </footer>
        </>
    );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
    return (
        <h3 className="mb-3 text-xs font-bold tracking-[0.05em] text-muted-foreground uppercase">
            {children}
        </h3>
    );
}

function FieldLabel({
    className,
    ...props
}: React.ComponentProps<typeof Label>) {
    return (
        <Label
            {...props}
            className={cn(
                'mb-1 block text-[13px] font-medium text-foreground/80',
                className,
            )}
        />
    );
}

function FieldError({ children }: { children: React.ReactNode }) {
    return (
        <p className="mt-1 text-xs font-medium text-destructive-text">
            {children}
        </p>
    );
}

function Field({
    id,
    label,
    error,
    className,
    children,
}: {
    id: string;
    label: string;
    error?: string;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={className}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {children}
            {error && <FieldError>{error}</FieldError>}
        </div>
    );
}

/** The courier's logo, or its initials; a house for own delivery. */
function ChoiceBadge({
    logo,
    label,
    own = false,
    small = false,
}: {
    logo?: string | null;
    label: string;
    own?: boolean;
    small?: boolean;
}) {
    return (
        <Avatar
            className={cn(
                'flex-none rounded-[10px]',
                small ? 'size-[30px] rounded-lg' : 'size-9',
            )}
        >
            {!own && logo && (
                <AvatarImage
                    src={logo}
                    alt=""
                    className="bg-white object-contain"
                />
            )}
            <AvatarFallback
                className={cn(
                    'rounded-[inherit] bg-primary/10 font-bold text-primary',
                    small ? 'text-xs' : 'text-sm',
                )}
            >
                {own ? '⌂' : initials(label)}
            </AvatarFallback>
        </Avatar>
    );
}

function PickedCard({
    icon,
    title,
    meta,
    onChange,
}: {
    icon: React.ReactNode;
    title: string;
    meta?: string;
    onChange?: () => void;
}) {
    const { t } = useTranslation();

    return (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-3 text-primary">
            {icon}
            <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{title}</p>
                {meta && <p className="truncate text-xs opacity-90">{meta}</p>}
            </div>
            {onChange && (
                <button
                    type="button"
                    className="h-10 rounded-md px-1 font-bold hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    onClick={onChange}
                >
                    {t('Change')}
                </button>
            )}
        </div>
    );
}

function SwitchRow({
    title,
    hint,
    checked,
    onChange,
}: {
    title: string;
    hint: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <label className="flex cursor-pointer items-center gap-3 border-b px-3.5 py-3 last:border-0">
            <span className="min-w-0 flex-1">
                <span className="block font-semibold">{title}</span>
                <span className="block text-xs text-muted-foreground">
                    {hint}
                </span>
            </span>
            <Switch checked={checked} onCheckedChange={onChange} />
        </label>
    );
}
