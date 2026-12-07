import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { formatCalendarDate, formatNumber } from '@/lib/format';
import type { Translator } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** One courier account and the cash it holds (see CashTracking). */
export type CashRow = {
    id: number;
    name: string;
    /** The courier company behind the account. */
    subtitle: string | null;
    image: string | null;
    /** The business owning the account. */
    business: { id: number; name: string; logo: string | null } | null;
    shipped: number;
    delivered: number;
    returned: number;
    inTransit: number;
    deliveryRatePct: number | null;
    returnRatePct: number | null;
    collectedMad: number;
    deliveryCostMad: number;
    /** Running balance, independent of the period filter. */
    stillOwedMad: number;
    unsettledParcels: number;
    lastSettlement: {
        at: string;
        status: 'matched' | 'short';
        differenceMad: number;
    } | null;
};

function money(value: number): string {
    return formatNumber(Math.round(value * 100) / 100);
}

function initials(name: string): string {
    return name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
}

/** Count with its share of the period's shipped parcels underneath. */
function CountWithRate({
    count,
    pct,
    tone,
}: {
    count: number;
    pct: number | null;
    tone?: 'success' | 'destructive';
}) {
    return (
        <div className="max-w-32 tabular-nums">
            <p>
                <span className="font-semibold">{formatNumber(count)}</span>
                {pct !== null && (
                    <span
                        className={cn(
                            'ml-1.5 text-xs',
                            tone === 'success' && 'text-success',
                            tone === 'destructive' && 'text-destructive',
                            !tone && 'text-muted-foreground',
                        )}
                    >
                        {pct}%
                    </span>
                )}
            </p>
            {pct !== null && (
                <div
                    className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                >
                    <div
                        className={cn(
                            'h-full rounded-full',
                            tone === 'success' && 'bg-success',
                            tone === 'destructive' && 'bg-destructive',
                            !tone && 'bg-muted-foreground/40',
                        )}
                        style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                </div>
            )}
        </div>
    );
}

function LogoAvatar({
    src,
    name,
    contain = false,
}: {
    src: string | null;
    name: string;
    contain?: boolean;
}) {
    return (
        <Avatar className="size-9 rounded-lg border border-border bg-muted">
            {src && (
                <AvatarImage
                    src={src}
                    alt=""
                    className={contain ? 'object-contain p-1' : 'object-cover'}
                />
            )}
            <AvatarFallback className="rounded-lg text-xs font-semibold">
                {initials(name)}
            </AvatarFallback>
        </Avatar>
    );
}

/**
 * The cash table's columns. `withBusiness` adds the business owning each
 * account, for the platform-wide page.
 */
export function createCashColumns({
    t,
    withBusiness = false,
}: {
    t: Translator;
    withBusiness?: boolean;
}): ColumnDef<CashRow>[] {
    const business: ColumnDef<CashRow>[] = withBusiness
        ? [
              {
                  id: 'business',
                  accessorFn: (row) => row.business?.name ?? '',
                  header: ({ column }) => (
                      <DataTableColumnHeader
                          column={column}
                          title={t('Business')}
                      />
                  ),
                  cell: ({ row }) =>
                      row.original.business ? (
                          <div className="flex items-center gap-3">
                              <LogoAvatar
                                  src={row.original.business.logo}
                                  name={row.original.business.name}
                              />
                              <span className="truncate font-medium">
                                  {row.original.business.name}
                              </span>
                          </div>
                      ) : (
                          <span className="text-muted-foreground">—</span>
                      ),
              },
          ]
        : [];

    return [
        ...business,
        {
            accessorKey: 'name',
            header: ({ column }) => (
                <DataTableColumnHeader column={column} title={t('Name')} />
            ),
            cell: ({ row }) => (
                <div className="flex items-center gap-3">
                    <LogoAvatar
                        src={row.original.image}
                        name={row.original.name}
                        contain
                    />
                    <div className="min-w-0">
                        <p className="truncate font-medium">
                            {row.original.name}
                        </p>
                        {row.original.subtitle && (
                            <p className="truncate text-xs text-muted-foreground">
                                {row.original.subtitle}
                            </p>
                        )}
                    </div>
                </div>
            ),
        },
        {
            accessorKey: 'shipped',
            header: ({ column }) => (
                <DataTableColumnHeader column={column} title={t('Shipped')} />
            ),
            cell: ({ row }) => (
                <div className="tabular-nums">
                    <span className="font-semibold">
                        {formatNumber(row.original.shipped)}
                    </span>
                    {row.original.inTransit > 0 && (
                        <span className="ml-1.5 text-xs text-muted-foreground">
                            {t(':count in transit', {
                                count: row.original.inTransit,
                            })}
                        </span>
                    )}
                </div>
            ),
        },
        {
            accessorKey: 'delivered',
            header: ({ column }) => (
                <DataTableColumnHeader column={column} title={t('Delivered')} />
            ),
            cell: ({ row }) => (
                <CountWithRate
                    count={row.original.delivered}
                    pct={row.original.deliveryRatePct}
                    tone="success"
                />
            ),
        },
        {
            accessorKey: 'returned',
            header: ({ column }) => (
                <DataTableColumnHeader column={column} title={t('Returned')} />
            ),
            cell: ({ row }) => (
                <CountWithRate
                    count={row.original.returned}
                    pct={row.original.returnRatePct}
                    tone={row.original.returned > 0 ? 'destructive' : undefined}
                />
            ),
        },
        {
            accessorKey: 'collectedMad',
            header: ({ column }) => (
                <DataTableColumnHeader column={column} title={t('Collected')} />
            ),
            cell: ({ row }) => (
                <span className="font-mono tabular-nums">
                    {money(row.original.collectedMad)}{' '}
                    <span className="text-xs text-muted-foreground">MAD</span>
                </span>
            ),
        },
        {
            accessorKey: 'deliveryCostMad',
            header: ({ column }) => (
                <DataTableColumnHeader
                    column={column}
                    title={t('Delivery cost')}
                />
            ),
            cell: ({ row }) => (
                <span className="font-mono text-muted-foreground tabular-nums">
                    {money(row.original.deliveryCostMad)}{' '}
                    <span className="text-xs">MAD</span>
                </span>
            ),
        },
        {
            accessorKey: 'stillOwedMad',
            header: ({ column }) => (
                <DataTableColumnHeader
                    column={column}
                    title={t('Still owed')}
                />
            ),
            cell: ({ row }) => {
                const owed = row.original.stillOwedMad;

                return (
                    <div className="tabular-nums">
                        <span
                            className={cn(
                                'font-mono text-base font-semibold',
                                owed > 0 && 'text-destructive',
                                owed <= 0 && 'text-muted-foreground',
                            )}
                        >
                            {money(owed)}{' '}
                            <span className="text-xs font-normal">MAD</span>
                        </span>
                        {row.original.unsettledParcels > 0 && (
                            <p className="text-xs text-muted-foreground">
                                {row.original.unsettledParcels === 1
                                    ? t(':count parcel not settled', {
                                          count: row.original.unsettledParcels,
                                      })
                                    : t(':count parcels not settled', {
                                          count: row.original.unsettledParcels,
                                      })}
                            </p>
                        )}
                    </div>
                );
            },
        },
        {
            id: 'lastSettlement',
            accessorFn: (row) => row.lastSettlement?.at ?? '',
            header: ({ column }) => (
                <DataTableColumnHeader
                    column={column}
                    title={t('Last settlement')}
                />
            ),
            cell: ({ row }) => {
                const last = row.original.lastSettlement;

                if (!last) {
                    return (
                        <span className="text-sm text-muted-foreground">
                            {t('None yet')}
                        </span>
                    );
                }

                const short = last.status === 'short';

                return (
                    <div className="text-sm">
                        <p className="tabular-nums">
                            {formatCalendarDate(last.at)}
                        </p>
                        <p
                            className={cn(
                                'inline-flex items-center gap-0.5 text-xs',
                                short ? 'text-destructive' : 'text-success',
                            )}
                        >
                            {short ? (
                                <ArrowDownRight
                                    aria-hidden
                                    className="size-3.5"
                                />
                            ) : (
                                <ArrowUpRight
                                    aria-hidden
                                    className="size-3.5"
                                />
                            )}
                            {short
                                ? t(':amount MAD short', {
                                      amount: money(
                                          Math.abs(last.differenceMad),
                                      ),
                                  })
                                : t('Matched')}
                        </p>
                    </div>
                );
            },
        },
    ];
}
