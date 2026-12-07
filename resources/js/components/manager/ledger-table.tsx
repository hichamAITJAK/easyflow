import {
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
    ArrowUpRight,
    Banknote,
    PackageCheck,
    PackageX,
    Search,
    Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataTable } from '@/components/data-table/data-table';
import {
    DataTableCard,
    DataTableCardFooter,
    DataTableCardTable,
    DataTableCardToolbar,
} from '@/components/data-table/data-table-card';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { DataTableResetFiltersButton } from '@/components/data-table/data-table-reset-filters-button';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/hooks/use-translation';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export type LedgerEntry = {
    id: number;
    type: 'commission' | 'reversal' | 'salary';
    amount: number;
    business: string | null;
    order_id: number | null;
    note: string | null;
    paid_at: string | null;
    created_at: string | null;
};

const TYPE_LABELS: Record<LedgerEntry['type'], string> = {
    commission: 'Delivered order',
    reversal: 'Order returned',
    salary: 'Salary',
};

const TYPE_ICONS: Record<LedgerEntry['type'], LucideIcon> = {
    commission: PackageCheck,
    reversal: PackageX,
    salary: Banknote,
};

const ANY = 'all';

export const ledgerMoney = (value: number) =>
    value.toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

/**
 * The lines behind what the platform owes an account manager, newest
 * first, in the app's standard data table: search, two filters, a column
 * picker. Shared by his own page and the super admin's.
 */
export function LedgerTable({ entries }: { entries: LedgerEntry[] }) {
    const { t } = useTranslation();
    const [search, setSearch] = useState('');
    const [type, setType] = useState(ANY);
    const [payment, setPayment] = useState(ANY);

    const filtering = search.trim() !== '' || type !== ANY || payment !== ANY;

    const visible = useMemo(() => {
        const needle = search.trim().toLowerCase();

        return entries.filter(
            (entry) =>
                (type === ANY || entry.type === type) &&
                (payment === ANY ||
                    (payment === 'paid') === (entry.paid_at !== null)) &&
                (needle === '' ||
                    `${entry.business ?? ''} ${entry.order_id ?? ''} ${entry.note ?? ''}`
                        .toLowerCase()
                        .includes(needle)),
        );
    }, [entries, search, type, payment]);

    const total = visible.reduce((sum, entry) => sum + entry.amount, 0);

    const [sorting, setSorting] = useState<SortingState>([
        { id: 'date', desc: true },
    ]);

    const columns = useMemo<ColumnDef<LedgerEntry>[]>(
        () => [
            {
                accessorFn: (entry) => entry.created_at ?? '',
                id: 'date',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('Date')} />
                ),
                cell: ({ row }) => (
                    <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                        {row.original.created_at
                            ? formatDateTime(row.original.created_at)
                            : '—'}
                    </span>
                ),
            },
            {
                accessorFn: (entry) => t(TYPE_LABELS[entry.type]),
                id: 'for',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('For')} />
                ),
                cell: ({ row }) => (
                    <div className="flex items-center gap-3">
                        <span
                            className={cn(
                                'flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground',
                                row.original.type === 'reversal' &&
                                    'border-destructive/20 bg-destructive/10 text-destructive',
                            )}
                        >
                            {(() => {
                                const Icon = TYPE_ICONS[row.original.type];

                                return <Icon className="size-4" />;
                            })()}
                        </span>
                        <div className="min-w-0">
                            <p className="truncate font-medium">
                                {t(TYPE_LABELS[row.original.type])}
                            </p>
                            {(row.original.order_id !== null ||
                                row.original.note) && (
                                <p className="truncate text-xs text-muted-foreground">
                                    {row.original.order_id !== null && (
                                        <span className="font-mono">
                                            {t('Order')} #
                                            {row.original.order_id}
                                        </span>
                                    )}
                                    {row.original.note}
                                </p>
                            )}
                        </div>
                    </div>
                ),
            },
            {
                accessorFn: (entry) => entry.business ?? '',
                id: 'business',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Business')}
                    />
                ),
                cell: ({ row }) =>
                    row.original.business ?? (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            {
                accessorFn: (entry) => entry.paid_at ?? '',
                id: 'payment',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Payment')}
                    />
                ),
                cell: ({ row }) =>
                    row.original.paid_at ? (
                        <div className="grid gap-0.5">
                            <span className="inline-flex items-center gap-1 text-sm font-medium text-success">
                                <ArrowUpRight className="size-3.5" />
                                {t('Paid')}
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                                {formatDateTime(row.original.paid_at)}
                            </span>
                        </div>
                    ) : (
                        <Badge
                            variant="outline"
                            className="rounded-full border-0 bg-[#EFA22C]/12 px-2.5 py-1 text-xs font-semibold text-[#A87110]"
                        >
                            {t('Not paid yet')}
                        </Badge>
                    ),
            },
            {
                accessorKey: 'amount',
                header: ({ column }) => (
                    <div className="flex justify-end">
                        <DataTableColumnHeader
                            column={column}
                            title={t('Amount')}
                        />
                    </div>
                ),
                cell: ({ row }) => (
                    <span
                        className={cn(
                            'block text-right whitespace-nowrap tabular-nums',
                            row.original.amount < 0 && 'text-destructive',
                        )}
                    >
                        <span className="font-mono text-sm font-semibold">
                            {row.original.amount > 0 ? '+' : ''}
                            {ledgerMoney(row.original.amount)}
                        </span>
                        <span className="ml-1 text-xs text-muted-foreground">
                            MAD
                        </span>
                    </span>
                ),
            },
        ],
        // `t` is stable per language; the page reloads on a language change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    const table = useReactTable({
        data: visible,
        columns,
        state: { sorting },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    const filterClass =
        'h-9 w-40 rounded-md border-input bg-card text-sm shadow-xs hover:bg-accent';

    return (
        <DataTableCard>
            <DataTableCardToolbar>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full max-w-sm sm:w-64">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            className="h-9 w-full rounded-md border-input bg-card pl-9 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
                            placeholder={t('Search a business or order…')}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            aria-label={t('Search a business or order…')}
                        />
                    </div>
                    <Select value={type} onValueChange={setType}>
                        <SelectTrigger
                            className={filterClass}
                            aria-label={t('Filter by kind')}
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ANY}>{t('Any kind')}</SelectItem>
                            {Object.entries(TYPE_LABELS).map(
                                ([value, label]) => (
                                    <SelectItem key={value} value={value}>
                                        {t(label)}
                                    </SelectItem>
                                ),
                            )}
                        </SelectContent>
                    </Select>
                    <Select value={payment} onValueChange={setPayment}>
                        <SelectTrigger
                            className={filterClass}
                            aria-label={t('Filter by payment')}
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ANY}>
                                {t('Paid or not')}
                            </SelectItem>
                            <SelectItem value="unpaid">
                                {t('Not paid yet')}
                            </SelectItem>
                            <SelectItem value="paid">{t('Paid')}</SelectItem>
                        </SelectContent>
                    </Select>
                    {filtering && (
                        <DataTableResetFiltersButton
                            onReset={() => {
                                setSearch('');
                                setType(ANY);
                                setPayment(ANY);
                            }}
                        />
                    )}
                </div>
                <DataTableViewOptions table={table} />
            </DataTableCardToolbar>

            <DataTableCardTable>
                <DataTable
                    table={table}
                    columnCount={columns.length}
                    emptyIcon={<Wallet />}
                    emptyMessage={
                        entries.length > 0
                            ? t('No line matches these filters')
                            : t('Nothing earned yet.')
                    }
                    emptyDescription={
                        entries.length > 0
                            ? t('Clear the filters to see every line.')
                            : t(
                                  'A line is added each time an order of these businesses is delivered.',
                              )
                    }
                />
            </DataTableCardTable>

            <DataTableCardFooter>
                <span className="text-xs text-muted-foreground">
                    {t(visible.length === 1 ? ':count line' : ':count lines', {
                        count: visible.length,
                    })}
                    {entries.length >= 200 &&
                        ` · ${t('Showing the latest 200 lines.')}`}
                </span>
                <span className="ml-auto text-xs font-semibold tabular-nums">
                    {t('Total')} {ledgerMoney(total)} MAD
                </span>
            </DataTableCardFooter>
        </DataTableCard>
    );
}
