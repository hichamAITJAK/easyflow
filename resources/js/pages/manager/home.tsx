import { Head, Link, router } from '@inertiajs/react';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type { ColumnDef } from '@tanstack/react-table';
import {
    ArrowRight,
    Building2,
    KeyRound,
    Loader2,
    MoreHorizontal,
    Search,
    Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataTable } from '@/components/data-table/data-table';
import {
    DataTableCard,
    DataTableCardFooter,
    DataTableCardTable,
    DataTableCardToolbar,
} from '@/components/data-table/data-table-card';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import Heading from '@/components/heading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/hooks/use-translation';
import ManagerLayout from '@/layouts/manager/layout';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { commissions } from '@/routes/manager';
import {
    open as openBusiness,
    show as showBusiness,
} from '@/routes/manager/businesses';
import type { BusinessStatus } from '@/types';

type ManagedBusiness = {
    id: number;
    name: string;
    slug: string;
    status: BusinessStatus;
    usersCount: number;
    createdAt: string;
    open: boolean;
    /** His amount per delivered order here; null when none is set. */
    commission: number | null;
    toConfirm: number;
    toShip: number;
    delivered: number;
    deliveryRate: number | null;
    owed: number;
};

/** Same chips as the super admin's businesses table. */
const STATUS_STYLES: Record<BusinessStatus, string> = {
    active: 'bg-[#16A08E]/10 text-[#0C7D6F]',
    suspended: 'bg-[#EFA22C]/12 text-[#A87110]',
    cancelled: 'bg-muted text-muted-foreground',
};

const STATUS_LABELS: Record<BusinessStatus, string> = {
    active: 'Active',
    suspended: 'Suspended',
    cancelled: 'Cancelled',
};

const money = (value: number) =>
    value.toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

/**
 * The account manager's starting point: every business he holds, in the
 * same table the super admin reads his businesses in, with the work
 * waiting in each and one button into it.
 */
export default function ManagerHome({
    businesses,
    windowDays,
    owed,
}: {
    businesses: ManagedBusiness[];
    windowDays: number;
    owed: number;
}) {
    const { t } = useTranslation();
    const [opening, setOpening] = useState<number | null>(null);
    const [search, setSearch] = useState('');

    const visible = useMemo(() => {
        const needle = search.trim().toLowerCase();

        return needle === ''
            ? businesses
            : businesses.filter((business) =>
                  `${business.name} ${business.slug}`
                      .toLowerCase()
                      .includes(needle),
              );
    }, [businesses, search]);

    const columns = useMemo<ColumnDef<ManagedBusiness>[]>(() => {
        const open = (id: number) => {
            setOpening(id);
            router.post(
                openBusiness(id).url,
                {},
                { onFinish: () => setOpening(null) },
            );
        };

        const count = (value: number, waiting = false) => (
            <span
                className={cn(
                    'font-mono text-sm tabular-nums',
                    waiting && value > 0 && 'font-semibold text-warning-text',
                    value === 0 && 'text-muted-foreground',
                )}
            >
                {value}
            </span>
        );

        return [
            {
                accessorKey: 'name',
                id: 'business',
                header: () => t('Business'),
                cell: ({ row }) => (
                    <div className="grid gap-0.5">
                        <span className="flex items-center gap-2 font-semibold">
                            <Link
                                href={showBusiness(row.original.id)}
                                className="hover:underline"
                            >
                                {row.original.name}
                            </Link>
                            {row.original.open && (
                                <Badge className="rounded-full px-2 py-0 text-[11px]">
                                    {t('Open now')}
                                </Badge>
                            )}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                            {row.original.slug}
                        </span>
                    </div>
                ),
            },
            {
                accessorKey: 'status',
                header: () => t('Status'),
                cell: ({ row }) => (
                    <Badge
                        variant="outline"
                        className={cn(
                            'rounded-full border-0 px-2.5 py-1 text-xs font-semibold',
                            STATUS_STYLES[row.original.status],
                        )}
                    >
                        {t(STATUS_LABELS[row.original.status])}
                    </Badge>
                ),
            },
            {
                accessorKey: 'usersCount',
                id: 'users',
                header: () => t('Users'),
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1.5 font-mono text-sm tabular-nums">
                        <Users className="size-4 text-muted-foreground" />
                        {row.original.usersCount}
                    </span>
                ),
            },
            {
                accessorKey: 'toConfirm',
                id: 'to confirm',
                header: () => t('To confirm'),
                cell: ({ row }) => count(row.original.toConfirm, true),
            },
            {
                accessorKey: 'toShip',
                id: 'to ship',
                header: () => t('To ship'),
                cell: ({ row }) => count(row.original.toShip, true),
            },
            {
                accessorKey: 'delivered',
                header: () => t('Delivered'),
                cell: ({ row }) => (
                    <span className="font-mono text-sm tabular-nums">
                        {row.original.delivered}
                        {row.original.deliveryRate !== null && (
                            <span className="ml-1.5 text-xs text-muted-foreground">
                                {row.original.deliveryRate}%
                            </span>
                        )}
                    </span>
                ),
            },
            {
                accessorKey: 'commission',
                id: 'per order',
                header: () => t('Per delivered order'),
                cell: ({ row }) => (
                    <span className="font-mono text-sm tabular-nums">
                        {row.original.commission !== null
                            ? `${money(row.original.commission)} MAD`
                            : '—'}
                    </span>
                ),
            },
            {
                accessorKey: 'owed',
                id: 'owed to you',
                header: () => t('Owed to you'),
                cell: ({ row }) => (
                    <span className="font-mono text-sm font-semibold tabular-nums">
                        {money(row.original.owed)} MAD
                    </span>
                ),
            },
            {
                accessorKey: 'createdAt',
                id: 'onboarded',
                header: () => t('Onboarded'),
                cell: ({ row }) => (
                    <span className="text-sm text-muted-foreground">
                        {formatDate(row.original.createdAt)}
                    </span>
                ),
            },
            {
                id: 'actions',
                enableHiding: false,
                header: () => <span className="sr-only">{t('Actions')}</span>,
                cell: ({ row }) => {
                    const business = row.original;

                    return (
                        <div className="flex items-center justify-end gap-1.5">
                            <Button
                                type="button"
                                size="sm"
                                className="h-8 rounded-md px-3 text-xs font-semibold"
                                disabled={opening !== null}
                                onClick={() => open(business.id)}
                            >
                                {opening === business.id && (
                                    <Loader2 className="animate-spin" />
                                )}
                                {business.open ? t('Continue') : t('Open')}
                                <ArrowRight />
                            </Button>
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8 rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                        aria-label={t('Actions for :name', {
                                            name: business.name,
                                        })}
                                    >
                                        <MoreHorizontal />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="end"
                                    className="w-52 rounded-md border-border bg-popover shadow-md"
                                >
                                    <DropdownMenuItem asChild>
                                        <Link href={showBusiness(business.id)}>
                                            <KeyRound />
                                            {t('Details and passwords')}
                                        </Link>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    );
                },
            },
        ];
        // `t` is stable per language; the page reloads on a language change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [opening]);

    const table = useReactTable({
        data: visible,
        columns,
        getCoreRowModel: getCoreRowModel(),
    });

    return (
        <ManagerLayout fullWidth>
            <Head title={t('My businesses')} />

            <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <Heading
                        title={t('My businesses')}
                        description={t(
                            'Open a business to work in it as its admin.',
                        )}
                    />
                    <Link
                        href={commissions()}
                        className="rounded-lg border bg-card px-4 py-2 text-right shadow-xs transition-colors hover:bg-accent"
                    >
                        <span className="block text-xs text-muted-foreground">
                            {t('Owed to you')}
                        </span>
                        <span className="block text-base leading-tight font-bold tabular-nums">
                            {money(owed)} MAD
                        </span>
                    </Link>
                </div>

                <DataTableCard>
                    <DataTableCardToolbar>
                        <div className="relative w-full max-w-sm sm:w-72">
                            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                className="h-9 w-full rounded-md border-input bg-card pl-9 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
                                placeholder={t('Search by name or slug…')}
                                value={search}
                                onChange={(event) =>
                                    setSearch(event.target.value)
                                }
                                aria-label={t('Search businesses')}
                            />
                        </div>
                        <DataTableViewOptions table={table} />
                    </DataTableCardToolbar>

                    <DataTableCardTable>
                        <DataTable
                            table={table}
                            columnCount={columns.length}
                            emptyIcon={<Building2 />}
                            emptyMessage={
                                businesses.length > 0
                                    ? t('No businesses match this search')
                                    : t('No business yet')
                            }
                            emptyDescription={
                                businesses.length > 0
                                    ? t('Clear the search to see them all.')
                                    : t(
                                          'The platform admin has not assigned you a business yet.',
                                      )
                            }
                        />
                    </DataTableCardTable>

                    <DataTableCardFooter>
                        <span className="text-xs text-muted-foreground">
                            {t(
                                'To confirm and To ship are counted now. Delivered covers orders of the last :days days.',
                                { days: windowDays },
                            )}
                        </span>
                    </DataTableCardFooter>
                </DataTableCard>
            </div>
        </ManagerLayout>
    );
}
