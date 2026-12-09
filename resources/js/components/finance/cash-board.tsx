import {
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { SortingState } from '@tanstack/react-table';
import { Banknote, Building2, PackageCheck, Truck, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
    PeriodFilter,
    DEFAULT_PERIOD,
} from '@/components/dashboard/dashboard-filters';
import type { DashboardFilterValues } from '@/components/dashboard/dashboard-filters';
import { DataTable } from '@/components/data-table/data-table';
import {
    DataTableCard,
    DataTableCardFilters,
    DataTableCardTable,
} from '@/components/data-table/data-table-card';
import { DataTableResetFiltersButton } from '@/components/data-table/data-table-reset-filters-button';
import { createCashColumns } from '@/components/finance/cash-columns';
import type { CashRow } from '@/components/finance/cash-columns';
import Heading from '@/components/heading';
import { StatFigure } from '@/components/stat-figure';
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useTableFilters } from '@/hooks/use-table-filters';
import { useTranslation } from '@/hooks/use-translation';
import { formatNumber } from '@/lib/format';

export type CashFilters = Pick<
    DashboardFilterValues,
    'period' | 'date_from' | 'date_to'
> & {
    /** Super admin only: one business's accounts. */
    business?: string;
};

export type CashBusinessOption = {
    id: number;
    name: string;
    logo: string | null;
};

const ALL_BUSINESSES = '__all__';

function money(value: number): string {
    return formatNumber(Math.round(value * 100) / 100);
}

/**
 * Cash tracking: where the cash-on-delivery money is, one row per courier
 * account. A business sees its own accounts; the super admin sees every
 * business's (pass `businesses`), each row naming its business.
 */
export function CashBoard({
    url,
    filters,
    couriers,
    businesses,
    description,
}: {
    /** The page to reload with the filters. */
    url: string;
    filters: CashFilters;
    couriers: CashRow[];
    /** Platform page: every business, for the filter and the column. */
    businesses?: CashBusinessOption[];
    description: string;
}) {
    const { t } = useTranslation();
    const platform = businesses !== undefined;

    const { draft, updateFilters, resetFilters, hasActiveFilters } =
        useTableFilters<CashFilters>(url, filters, [
            'period',
            'date_from',
            'date_to',
            'business',
        ]);

    const [sorting, setSorting] = useState<SortingState>([
        { id: 'stillOwedMad', desc: true },
    ]);

    const columns = useMemo(
        () => createCashColumns({ t, withBusiness: platform }),
        [t, platform],
    );

    const table = useReactTable({
        data: couriers,
        columns,
        state: { sorting },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    const totals = useMemo(() => {
        const shipped = couriers.reduce((sum, row) => sum + row.shipped, 0);
        const delivered = couriers.reduce((sum, row) => sum + row.delivered, 0);

        return {
            owed: couriers.reduce(
                (sum, row) => sum + Math.max(0, row.stillOwedMad),
                0,
            ),
            collected: couriers.reduce((sum, row) => sum + row.collectedMad, 0),
            delivered,
            rate: shipped > 0 ? Math.round((delivered / shipped) * 100) : null,
            businesses: new Set(
                couriers.map((row) => row.business?.id).filter(Boolean),
            ).size,
        };
    }, [couriers]);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <Heading
                    className="mb-0"
                    title={t('Cash tracking')}
                    description={description}
                />

                <DataTableCardFilters className="border-0 p-0">
                    {platform && (
                        <div className="grid gap-1.5">
                            <Label htmlFor="cash-business-filter">
                                {t('Business')}
                            </Label>
                            <Select
                                value={draft.business ?? ALL_BUSINESSES}
                                onValueChange={(value) =>
                                    updateFilters({
                                        business:
                                            value === ALL_BUSINESSES
                                                ? undefined
                                                : value,
                                    })
                                }
                            >
                                <SelectTrigger
                                    id="cash-business-filter"
                                    className="w-56 bg-card"
                                >
                                    <Building2 className="size-4 text-muted-foreground" />
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent align="end">
                                    <SelectItem value={ALL_BUSINESSES}>
                                        {t('All businesses')}
                                    </SelectItem>
                                    {businesses.map((business) => (
                                        <SelectItem
                                            key={business.id}
                                            value={String(business.id)}
                                        >
                                            {business.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                    <PeriodFilter
                        idPrefix="cash"
                        draft={{
                            period: draft.period ?? DEFAULT_PERIOD,
                            date_from: draft.date_from,
                            date_to: draft.date_to,
                        }}
                        onChange={(next) => updateFilters(next)}
                    />
                    {hasActiveFilters && (
                        <DataTableResetFiltersButton onReset={resetFilters} />
                    )}
                </DataTableCardFilters>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatFigure
                    label={t('Still owed')}
                    caption={
                        platform && !draft.business
                            ? t(':count businesses · running balance', {
                                  count: totals.businesses,
                              })
                            : t('Running balance, not tied to the period')
                    }
                    value={money(totals.owed)}
                    unit="MAD"
                    icon={Wallet}
                    tone={totals.owed > 0 ? 'destructive' : undefined}
                />
                <StatFigure
                    label={t('Collected')}
                    caption={t('Delivered in the period')}
                    value={money(totals.collected)}
                    unit="MAD"
                    icon={Banknote}
                />
                <StatFigure
                    label={t('Delivered')}
                    caption={t('Parcels in the period')}
                    value={formatNumber(totals.delivered)}
                    icon={PackageCheck}
                />
                <StatFigure
                    label={t('Delivery rate')}
                    caption={t('Delivered over shipped, in the period')}
                    value={totals.rate === null ? '—' : `${totals.rate}%`}
                    icon={Truck}
                />
            </div>

            {couriers.length === 0 ? (
                <Empty className="border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <Truck />
                        </EmptyMedia>
                        <EmptyTitle>{t('No courier connected yet')}</EmptyTitle>
                        <EmptyDescription>
                            {platform
                                ? t(
                                      'No business has connected a delivery courier yet.',
                                  )
                                : t(
                                      'Connect a delivery courier to start tracking its cash here.',
                                  )}
                        </EmptyDescription>
                    </EmptyHeader>
                </Empty>
            ) : (
                <DataTableCard>
                    <DataTableCardTable>
                        <DataTable table={table} columnCount={columns.length} />
                    </DataTableCardTable>
                </DataTableCard>
            )}
        </div>
    );
}
