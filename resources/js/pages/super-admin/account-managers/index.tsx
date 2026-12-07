import { Head, Link, router } from '@inertiajs/react';
import {
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
    Briefcase,
    Building2,
    ChevronRight,
    Plus,
    Search,
    Users,
    Wallet,
} from 'lucide-react';
import { cloneElement, useMemo, useState } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { DataTable } from '@/components/data-table/data-table';
import {
    DataTableCard,
    DataTableCardFooter,
    DataTableCardTable,
    DataTableCardToolbar,
} from '@/components/data-table/data-table-card';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { DataTableResetFiltersButton } from '@/components/data-table/data-table-reset-filters-button';
import Heading from '@/components/heading';
import { ledgerMoney } from '@/components/manager/ledger-table';
import { StatFigure } from '@/components/stat-figure';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MANAGER_WORDS, managerRoutes } from './kind';
import type { ManagerKind } from './kind';

export type AccountManagerSummary = {
    id: number;
    name: string;
    email: string;
    status: 'active' | 'invited' | 'disabled';
    avatar: string | null;
    last_login_at: string | null;
    payment_mode: 'salary' | 'commission' | 'salary_and_commission' | null;
    salary_amount: string | null;
    salary_period: 'weekly' | 'monthly' | null;
    businesses: {
        business_id: number;
        name: string;
        commission: string | null;
    }[];
    owed: number;
};

export const PAYMENT_MODE_LABELS: Record<string, string> = {
    salary: 'Salary',
    commission: 'Commission',
    salary_and_commission: 'Salary and commission',
};

export function initials(name: string): string {
    return name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
}

/**
 * The platform's account managers: who holds which businesses, how each
 * is paid, and what is owed to him today.
 */
export default function SuperAdminAccountManagersIndex({
    managers,
    kind = 'account',
}: {
    managers: AccountManagerSummary[];
    kind?: ManagerKind;
}) {
    const { t } = useTranslation();
    const { create, edit } = managerRoutes(kind);
    const words = MANAGER_WORDS[kind];
    const [search, setSearch] = useState('');
    const [sorting, setSorting] = useState<SortingState>([
        { id: 'owed', desc: true },
    ]);

    const visible = useMemo(() => {
        const needle = search.trim().toLowerCase();

        if (needle === '') {
            return managers;
        }

        return managers.filter((manager) =>
            [
                manager.name,
                manager.email,
                ...manager.businesses.map((business) => business.name),
            ]
                .join(' ')
                .toLowerCase()
                .includes(needle),
        );
    }, [managers, search]);

    const totals = useMemo(
        () => ({
            owed: managers.reduce(
                (sum, manager) => sum + Math.max(0, manager.owed),
                0,
            ),
            businesses: managers.reduce(
                (sum, manager) => sum + manager.businesses.length,
                0,
            ),
            active: managers.filter((manager) => manager.status !== 'disabled')
                .length,
        }),
        [managers],
    );

    const columns = useMemo<ColumnDef<AccountManagerSummary>[]>(
        () => [
            {
                accessorKey: 'name',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('Name')} />
                ),
                cell: ({ row }) => (
                    <div className="flex items-center gap-3">
                        <Avatar className="size-9 rounded-lg border border-border bg-muted">
                            <AvatarFallback className="rounded-lg text-xs font-semibold">
                                {initials(row.original.name)}
                            </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                            <p className="flex items-center gap-2 truncate font-medium">
                                {row.original.name}
                                {row.original.status === 'disabled' && (
                                    <Badge variant="outline">
                                        {t('Disabled')}
                                    </Badge>
                                )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                                {row.original.email}
                            </p>
                        </div>
                    </div>
                ),
            },
            {
                accessorFn: (manager) => manager.businesses.length,
                id: 'businesses',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Businesses')}
                    />
                ),
                cell: ({ row }) =>
                    row.original.businesses.length === 0 ? (
                        <span className="text-muted-foreground">
                            {t('None yet')}
                        </span>
                    ) : (
                        <div className="flex max-w-md flex-wrap gap-1.5">
                            {row.original.businesses.map((business) => (
                                <Badge
                                    key={business.business_id}
                                    variant="secondary"
                                    className="font-medium"
                                >
                                    {business.name}
                                    {business.commission !== null && (
                                        <span className="ml-1 font-mono font-normal text-muted-foreground tabular-nums">
                                            {ledgerMoney(
                                                Number(business.commission),
                                            )}
                                        </span>
                                    )}
                                </Badge>
                            ))}
                        </div>
                    ),
            },
            {
                accessorFn: (manager) =>
                    manager.payment_mode
                        ? t(PAYMENT_MODE_LABELS[manager.payment_mode])
                        : '',
                id: 'pay',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('Pay')} />
                ),
                cell: ({ row }) => (
                    <div className="grid gap-0.5">
                        <span>
                            {row.original.payment_mode
                                ? t(
                                      PAYMENT_MODE_LABELS[
                                          row.original.payment_mode
                                      ],
                                  )
                                : '—'}
                        </span>
                        {row.original.salary_amount !== null && (
                            <span className="text-xs text-muted-foreground tabular-nums">
                                {ledgerMoney(
                                    Number(row.original.salary_amount),
                                )}{' '}
                                MAD ·{' '}
                                {t(
                                    row.original.salary_period === 'weekly'
                                        ? 'per week'
                                        : 'per month',
                                )}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                accessorFn: (manager) => manager.last_login_at ?? '',
                id: 'last_login',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Last sign-in')}
                    />
                ),
                cell: ({ row }) => (
                    <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                        {row.original.last_login_at
                            ? formatDateTime(row.original.last_login_at)
                            : t('Never')}
                    </span>
                ),
            },
            {
                accessorKey: 'owed',
                header: ({ column }) => (
                    <div className="flex justify-end">
                        <DataTableColumnHeader
                            column={column}
                            title={t('Owed')}
                        />
                    </div>
                ),
                cell: ({ row }) => (
                    <span className="block text-right whitespace-nowrap tabular-nums">
                        <span
                            className={cn(
                                'font-mono text-sm font-semibold',
                                row.original.owed > 0
                                    ? 'text-destructive'
                                    : 'text-muted-foreground',
                            )}
                        >
                            {ledgerMoney(row.original.owed)}
                        </span>
                        <span
                            className={cn(
                                'ml-1 text-xs',
                                row.original.owed > 0
                                    ? 'text-destructive'
                                    : 'text-muted-foreground',
                            )}
                        >
                            MAD
                        </span>
                    </span>
                ),
            },
            {
                id: 'open',
                enableSorting: false,
                header: () => <span className="sr-only">{t('Actions')}</span>,
                cell: ({ row }) => (
                    <Link
                        href={edit(row.original.id)}
                        aria-label={t('Open')}
                        className="ml-auto flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <ChevronRight className="size-4" />
                    </Link>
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

    const addButton = (
        <Button asChild className="h-10 rounded-lg px-4 text-sm font-semibold">
            <Link href={create()}>
                <Plus />
                {t(words.add)}
            </Link>
        </Button>
    );

    return (
        <SuperAdminLayout fullWidth>
            <Head title={t(words.many)} />

            <div className="space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <Heading
                        className="mb-0"
                        title={t(words.many)}
                        description={t(words.indexDescription)}
                    />
                    {managers.length > 0 && addButton}
                </div>

                {managers.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Briefcase />
                            </EmptyMedia>
                            <EmptyTitle>{t(words.empty)}</EmptyTitle>
                            <EmptyDescription>
                                {t(
                                    'Create one, give him his businesses and set what he earns on each delivered order.',
                                )}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>{addButton}</EmptyContent>
                    </Empty>
                ) : (
                    <>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <StatFigure
                                label={t('Owed to them')}
                                caption={t('Not paid yet, all managers')}
                                value={ledgerMoney(totals.owed)}
                                unit="MAD"
                                icon={Wallet}
                                tone={
                                    totals.owed > 0 ? 'destructive' : undefined
                                }
                            />
                            <StatFigure
                                label={t(words.many)}
                                caption={t(':count can sign in', {
                                    count: totals.active,
                                })}
                                value={String(managers.length)}
                                icon={Users}
                            />
                            <StatFigure
                                label={t('Businesses held')}
                                caption={t('A business has one manager only')}
                                value={String(totals.businesses)}
                                icon={Building2}
                            />
                        </div>

                        <DataTableCard>
                            <DataTableCardToolbar>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative w-full max-w-sm sm:w-72">
                                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            className="h-9 w-full rounded-md border-input bg-card pl-9 text-sm shadow-xs"
                                            placeholder={t(
                                                'Search a manager or business…',
                                            )}
                                            aria-label={t(
                                                'Search a manager or business…',
                                            )}
                                            value={search}
                                            onChange={(event) =>
                                                setSearch(event.target.value)
                                            }
                                        />
                                    </div>
                                    {search !== '' && (
                                        <DataTableResetFiltersButton
                                            onReset={() => setSearch('')}
                                        />
                                    )}
                                </div>
                            </DataTableCardToolbar>

                            <DataTableCardTable>
                                <DataTable
                                    table={table}
                                    columnCount={columns.length}
                                    emptyIcon={<Search />}
                                    emptyMessage={t(
                                        'No manager matches this search',
                                    )}
                                    renderRow={(row, children) =>
                                        cloneElement(
                                            children as ReactElement<
                                                ComponentProps<'tr'>
                                            >,
                                            {
                                                className: 'cursor-pointer',
                                                onClick: () =>
                                                    router.visit(
                                                        edit(row.original.id),
                                                    ),
                                            },
                                        )
                                    }
                                />
                            </DataTableCardTable>

                            <DataTableCardFooter>
                                <span>
                                    {t(
                                        visible.length === 1
                                            ? ':count manager'
                                            : ':count managers',
                                        { count: visible.length },
                                    )}
                                </span>
                                <span className="font-semibold text-foreground tabular-nums">
                                    {t('Owed')} {ledgerMoney(totals.owed)} MAD
                                </span>
                            </DataTableCardFooter>
                        </DataTableCard>
                    </>
                )}
            </div>
        </SuperAdminLayout>
    );
}
