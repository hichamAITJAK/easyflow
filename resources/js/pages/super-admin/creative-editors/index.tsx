import { Head, Link, router } from '@inertiajs/react';
import {
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
    ChevronRight,
    Clapperboard,
    Palette,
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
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
import { initials } from '@/pages/super-admin/account-managers/index';
import { index as creativeCommissionsIndex } from '@/routes/super-admin/creative-commissions';
import { create, edit } from '@/routes/super-admin/creative-editors';
import { index as creativesIndex } from '@/routes/super-admin/creatives';

export type CreativeEditorSummary = {
    id: number;
    name: string;
    email: string;
    status: 'active' | 'invited' | 'disabled';
    avatar: string | null;
    last_login_at: string | null;
};

type EditorRow = CreativeEditorSummary & {
    products: number;
    works: number;
    open: number;
    owed: number;
    paid: number;
};

/**
 * The platform's creatives editors: who they are, how much work they have
 * on, and what the platform owes each one.
 */
export default function SuperAdminCreativeEditorsIndex({
    editors,
}: {
    editors: EditorRow[];
}) {
    const { t } = useTranslation();
    const [search, setSearch] = useState('');
    const [sorting, setSorting] = useState<SortingState>([
        { id: 'owed', desc: true },
    ]);

    const visible = useMemo(() => {
        const needle = search.trim().toLowerCase();

        return needle === ''
            ? editors
            : editors.filter((editor) =>
                  `${editor.name} ${editor.email}`
                      .toLowerCase()
                      .includes(needle),
              );
    }, [editors, search]);

    const totals = useMemo(
        () => ({
            owed: editors.reduce(
                (sum, editor) => sum + Math.max(0, editor.owed),
                0,
            ),
            paid: editors.reduce((sum, editor) => sum + editor.paid, 0),
            open: editors.reduce((sum, editor) => sum + editor.open, 0),
            active: editors.filter((editor) => editor.status !== 'disabled')
                .length,
        }),
        [editors],
    );

    const columns = useMemo<ColumnDef<EditorRow>[]>(
        () => [
            {
                accessorKey: 'name',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('Name')} />
                ),
                cell: ({ row }) => (
                    <div className="flex items-center gap-3">
                        <Avatar className="size-9 rounded-lg border border-border bg-muted">
                            {row.original.avatar && (
                                <AvatarImage
                                    src={row.original.avatar}
                                    alt=""
                                    className="rounded-lg object-cover"
                                />
                            )}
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
                accessorKey: 'products',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Products')}
                    />
                ),
                cell: ({ row }) => (
                    <span className="font-semibold tabular-nums">
                        {row.original.products}
                    </span>
                ),
            },
            {
                accessorKey: 'open',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('In progress')}
                    />
                ),
                cell: ({ row }) => (
                    <span
                        className={cn(
                            'font-semibold tabular-nums',
                            row.original.open === 0 && 'text-muted-foreground',
                        )}
                    >
                        {row.original.open}
                    </span>
                ),
            },
            {
                accessorKey: 'works',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Validated')}
                    />
                ),
                cell: ({ row }) => (
                    <span className="font-semibold tabular-nums">
                        {row.original.works}
                    </span>
                ),
            },
            {
                accessorFn: (editor) => editor.last_login_at ?? '',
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
                    <span
                        className={cn(
                            'block text-right whitespace-nowrap tabular-nums',
                            row.original.owed > 0
                                ? 'text-destructive'
                                : 'text-muted-foreground',
                        )}
                    >
                        <span className="font-mono text-sm font-semibold">
                            {ledgerMoney(row.original.owed)}
                        </span>
                        <span className="ml-1 text-xs">MAD</span>
                    </span>
                ),
            },
            {
                id: 'open-row',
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
                {t('Add creatives editor')}
            </Link>
        </Button>
    );

    return (
        <SuperAdminLayout fullWidth>
            <Head title={t('Creative editors')} />

            <div className="space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <Heading
                        className="mb-0"
                        title={t('Creative editors')}
                        description={t(
                            'They make the videos and statics of your Creatives products. They belong to no business: you pay them.',
                        )}
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button asChild variant="outline" className="h-10">
                            <Link href={creativeCommissionsIndex()}>
                                <Wallet />
                                {t('Commissions & invoices')}
                            </Link>
                        </Button>
                        <Button asChild variant="outline" className="h-10">
                            <Link href={creativesIndex()}>
                                <Clapperboard />
                                {t('Creatives')}
                            </Link>
                        </Button>
                        {editors.length > 0 && addButton}
                    </div>
                </div>

                {editors.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Palette />
                            </EmptyMedia>
                            <EmptyTitle>
                                {t('No creatives editor yet')}
                            </EmptyTitle>
                            <EmptyDescription>
                                {t(
                                    'Add one, then give him products from Creatives.',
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
                                caption={t('Validated work not paid yet')}
                                value={ledgerMoney(totals.owed)}
                                unit="MAD"
                                icon={Wallet}
                                tone={
                                    totals.owed > 0 ? 'destructive' : undefined
                                }
                            />
                            <StatFigure
                                label={t('Creative editors')}
                                caption={t(':count can sign in', {
                                    count: totals.active,
                                })}
                                value={String(editors.length)}
                                icon={Users}
                            />
                            <StatFigure
                                label={t('In progress')}
                                caption={t(
                                    'Requests sent, returned or in edits',
                                )}
                                value={String(totals.open)}
                                icon={Clapperboard}
                            />
                        </div>

                        <DataTableCard>
                            <DataTableCardToolbar>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative w-full max-w-sm sm:w-72">
                                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            className="h-9 w-full rounded-md border-input bg-card pl-9 text-sm shadow-xs"
                                            placeholder={t('Search an editor…')}
                                            aria-label={t('Search an editor…')}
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
                                        'No editor matches this search',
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
                                            ? ':count editor'
                                            : ':count editors',
                                        { count: visible.length },
                                    )}
                                </span>
                                <span className="font-semibold text-foreground tabular-nums">
                                    {t('Paid so far')}{' '}
                                    {ledgerMoney(totals.paid)} MAD
                                </span>
                            </DataTableCardFooter>
                        </DataTableCard>
                    </>
                )}
            </div>
        </SuperAdminLayout>
    );
}
