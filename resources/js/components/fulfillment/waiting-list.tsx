import { ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/hooks/use-translation';
import type { FulfillmentScanResult } from '@/types/fulfillment';

export type WaitingKind = 'prepare' | 'returns';

/**
 * The parcels behind one of the two counters: what is waiting to be
 * prepared, or the returns still to receive. Oldest first, as the server
 * sends them.
 *
 * Tapping a parcel opens it exactly as a scan would, with its one button.
 * That is the way through when a label is torn or will not read; the scan
 * stays the normal way to work.
 */
export function WaitingList({
    kind,
    parcels,
    total,
    loading,
    onOpen,
}: {
    kind: WaitingKind;
    /** Null until the first load answers. */
    parcels: FulfillmentScanResult[] | null;
    total: number;
    loading: boolean;
    onOpen: (parcel: FulfillmentScanResult) => void;
}) {
    const { t } = useTranslation();
    const [search, setSearch] = useState('');

    if (parcels === null) {
        return (
            <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {[0, 1, 2].map((key) => (
                    <div
                        key={key}
                        className="space-y-2 border-b border-border p-4 last:border-0"
                    >
                        <Skeleton className="h-4 w-44" />
                        <Skeleton className="h-3 w-60" />
                    </div>
                ))}
            </div>
        );
    }

    const needle = search.trim().toLowerCase();
    const visible =
        needle === ''
            ? parcels
            : parcels.filter(({ order }) =>
                  [
                      order.courier_tracking_number,
                      order.reference,
                      order.customer_name,
                      order.customer_city,
                      order.courier,
                  ].some((value) => value?.toLowerCase().includes(needle)),
              );

    return (
        <div className="mt-4" aria-busy={loading}>
            {/* Worth a search box only once the list no longer fits a screen. */}
            {parcels.length > 6 && (
                <div className="relative mb-3">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={t('Search tracking, customer or city')}
                        aria-label={t('Search tracking, customer or city')}
                        className="h-11 rounded-lg bg-card pl-10 shadow-xs"
                        autoComplete="off"
                        enterKeyHint="search"
                    />
                </div>
            )}

            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {visible.length === 0 ? (
                    <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                        {parcels.length > 0
                            ? t('No parcel matches this search.')
                            : kind === 'prepare'
                              ? t('Nothing waiting to be prepared.')
                              : t('No returns waiting.')}
                    </p>
                ) : (
                    <ul>
                        {visible.map((parcel) => {
                            const { order } = parcel;
                            const details = [
                                order.customer_name,
                                order.customer_city,
                                order.courier,
                            ].filter(Boolean);
                            const items = order.items
                                .map(
                                    (item) =>
                                        `${item.quantity}× ${item.name ?? t('Unnamed item')}`,
                                )
                                .join(', ');

                            return (
                                <li
                                    key={order.id}
                                    className="border-b border-border last:border-0"
                                >
                                    <button
                                        type="button"
                                        onClick={() => onOpen(parcel)}
                                        className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="flex min-w-0 items-baseline gap-2">
                                                <span className="truncate font-mono text-sm font-semibold">
                                                    {order.courier_tracking_number ??
                                                        order.reference ??
                                                        `#${order.id}`}
                                                </span>
                                                {order.courier_tracking_number &&
                                                    order.reference && (
                                                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                                            {order.reference}
                                                        </span>
                                                    )}
                                            </span>
                                            {details.length > 0 && (
                                                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                                    {details.join(' · ')}
                                                </span>
                                            )}
                                            {items !== '' && (
                                                <span className="mt-1 block truncate text-[13px]">
                                                    {items}
                                                </span>
                                            )}
                                        </span>
                                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            <p className="mt-3 text-xs text-muted-foreground">
                {total > parcels.length
                    ? t(
                          'Showing the :shown oldest of :total. Scan them to see the rest.',
                          { shown: parcels.length, total },
                      )
                    : t(
                          parcels.length === 1
                              ? ':count parcel waiting'
                              : ':count parcels waiting',
                          { count: parcels.length },
                      )}
            </p>
        </div>
    );
}
