import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
    ArrowLeft,
    AtSign,
    Check,
    Clock,
    Copy,
    ExternalLink,
    Eye,
    EyeOff,
    KeyRound,
    Landmark,
    LoaderCircle,
    LockKeyhole,
    Mail,
    MoreHorizontal,
    Pencil,
    Plus,
    Search,
    ShieldCheck,
    Store,
    Trash2,
    Truck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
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
import InputError from '@/components/input-error';
import PasswordInput from '@/components/password-input';
import { StatFigure } from '@/components/stat-figure';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { useTranslation } from '@/hooks/use-translation';
import ManagerLayout from '@/layouts/manager/layout';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { show as managerBusiness } from '@/routes/manager/businesses';
import { show as platformBusiness } from '@/routes/super-admin/businesses';
import {
    destroy as destroyAccess,
    store as storeAccess,
    update as updateAccess,
} from '@/routes/super-admin/businesses/accesses';

type AccessKind = 'courier' | 'store' | 'bank' | 'email' | 'social' | 'other';

type Access = {
    id: number;
    kind: AccessKind;
    label: string;
    url: string | null;
    login: string | null;
    secret: string | null;
    notes: string | null;
    updatedAt: string | null;
    updatedBy: string | null;
};

const KIND_LABELS: Record<AccessKind, string> = {
    courier: 'Delivery companies',
    store: 'Stores',
    bank: 'Banks',
    email: 'Emails',
    social: 'Social media',
    other: 'Other',
};

const KIND_SINGULAR: Record<AccessKind, string> = {
    courier: 'Delivery company',
    store: 'Store',
    bank: 'Bank',
    email: 'Email',
    social: 'Social media',
    other: 'Other',
};

const KIND_ICONS: Record<AccessKind, LucideIcon> = {
    courier: Truck,
    store: Store,
    bank: Landmark,
    email: Mail,
    social: AtSign,
    other: KeyRound,
};

/** What each type of login usually holds, as a hint in the form. */
const KIND_HINTS: Record<AccessKind, string> = {
    courier: 'Sendit, Ozon Express, Coliix…',
    store: 'Shopify, YouCan, WooCommerce…',
    bank: 'CIH, Attijariwafa, BMCE…',
    email: 'Gmail, Outlook…',
    social: 'Facebook, Instagram, TikTok…',
    other: 'Anything else',
};

type AccessForm = {
    kind: AccessKind;
    label: string;
    url: string;
    login: string;
    secret: string;
    notes: string;
};

const EMPTY_FORM: AccessForm = {
    kind: 'courier',
    label: '',
    url: '',
    login: '',
    secret: '',
    notes: '',
};

const ALL = '__all__';

/** A pasted "site.com" becomes a link that opens it, not a relative path. */
function href(url: string): string {
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * The logins of one business: delivery companies, stores, banks, emails,
 * social media... The super admin keeps them; the account manager of the
 * business reads them here to do his work. Secrets stay masked until asked
 * for.
 */
export default function BusinessAccesses({
    business,
    kinds,
    accesses,
    scope,
}: {
    business: { id: number; name: string; logo: string | null };
    kinds: AccessKind[];
    accesses: Access[];
    /** 'manager' for the account manager's read-only view in his shell. */
    scope: 'platform' | 'manager';
}) {
    const { t } = useTranslation();
    const asManager = scope === 'manager';
    const Layout = asManager ? ManagerLayout : SuperAdminLayout;

    const [search, setSearch] = useState('');
    const [kind, setKind] = useState<AccessKind | typeof ALL>(ALL);
    const [sorting, setSorting] = useState<SortingState>([
        { id: 'label', desc: false },
    ]);
    const [editing, setEditing] = useState<Access | 'new' | null>(null);
    const [deleting, setDeleting] = useState<Access | null>(null);

    const counts = useMemo(() => {
        const out = {} as Record<AccessKind, number>;

        for (const each of kinds) {
            out[each] = accesses.filter((a) => a.kind === each).length;
        }

        return out;
    }, [kinds, accesses]);

    const visible = useMemo(() => {
        const needle = search.trim().toLowerCase();

        return accesses.filter(
            (access) =>
                (kind === ALL || access.kind === kind) &&
                (needle === '' ||
                    `${access.label} ${access.url ?? ''} ${access.login ?? ''}`
                        .toLowerCase()
                        .includes(needle)),
        );
    }, [accesses, kind, search]);

    const summary = useMemo(() => {
        const latest = accesses
            .filter((a) => a.updatedAt !== null)
            .sort((a, b) =>
                (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
            )[0];

        return {
            withPassword: accesses.filter((a) => a.secret).length,
            types: kinds.filter((each) => counts[each] > 0).length,
            latest: latest ?? null,
        };
    }, [accesses, kinds, counts]);

    const columns = useMemo<ColumnDef<Access>[]>(
        () => [
            {
                accessorKey: 'label',
                header: ({ column }) => (
                    <DataTableColumnHeader column={column} title={t('Name')} />
                ),
                cell: ({ row }) => <AccessName access={row.original} />,
            },
            {
                accessorFn: (access) => access.login ?? '',
                id: 'login',
                enableSorting: false,
                header: () => t('Login'),
                cell: ({ row }) =>
                    row.original.login ? (
                        <CopyValue value={row.original.login} />
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            {
                id: 'secret',
                enableSorting: false,
                header: () => t('Password'),
                cell: ({ row }) =>
                    row.original.secret ? (
                        <SecretValue value={row.original.secret} />
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            {
                id: 'notes',
                enableSorting: false,
                header: () => t('Notes'),
                cell: ({ row }) =>
                    row.original.notes ? (
                        <p className="line-clamp-2 max-w-72 text-sm whitespace-pre-line text-muted-foreground">
                            {row.original.notes}
                        </p>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            {
                accessorFn: (access) => access.updatedAt ?? '',
                id: 'updated',
                header: ({ column }) => (
                    <DataTableColumnHeader
                        column={column}
                        title={t('Last change')}
                    />
                ),
                cell: ({ row }) =>
                    row.original.updatedAt ? (
                        <div className="grid gap-0.5 whitespace-nowrap">
                            <span className="text-sm tabular-nums">
                                {formatDateTime(row.original.updatedAt)}
                            </span>
                            {row.original.updatedBy && (
                                <span className="text-xs text-muted-foreground">
                                    {row.original.updatedBy}
                                </span>
                            )}
                        </div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    ),
            },
            ...(asManager
                ? []
                : [
                      {
                          id: 'actions',
                          enableSorting: false,
                          header: () => (
                              <span className="sr-only">{t('Actions')}</span>
                          ),
                          cell: ({ row }) => (
                              <RowActions
                                  access={row.original}
                                  onEdit={setEditing}
                                  onDelete={setDeleting}
                              />
                          ),
                      } satisfies ColumnDef<Access>,
                  ]),
        ],
        // `t` is stable per language; the page reloads on a language change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [asManager],
    );

    const table = useReactTable({
        data: visible,
        columns,
        state: { sorting },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    const addButton = !asManager && (
        <Button
            className="h-10 rounded-lg px-4 text-sm font-semibold"
            onClick={() => setEditing('new')}
        >
            <Plus />
            {t('Add access')}
        </Button>
    );

    const filtered = search !== '' || kind !== ALL;

    return (
        <Layout fullWidth>
            <Head title={`${t('Accesses')} · ${business.name}`} />

            <div className="space-y-6">
                <div className="space-y-4">
                    <Link
                        href={
                            asManager
                                ? managerBusiness(business.id)
                                : platformBusiness(business.id)
                        }
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" />
                        {t('Back to :business', { business: business.name })}
                    </Link>

                    <div className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-center">
                        <div className="flex items-center gap-3">
                            <Heading
                                className="mb-0"
                                title={t('Accesses')}
                                description={
                                    asManager
                                        ? t(
                                              'The logins of :business, kept by the super admin. Read only.',
                                              { business: business.name },
                                          )
                                        : t(
                                              'The logins of :business: delivery companies, stores, banks... Its account manager can read them; its own team cannot.',
                                              { business: business.name },
                                          )
                                }
                            />
                            <Badge
                                variant="outline"
                                className="mt-1 self-start"
                            >
                                {business.name}
                            </Badge>
                        </div>
                        {accesses.length > 0 && addButton}
                    </div>
                </div>

                {accesses.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <LockKeyhole />
                            </EmptyMedia>
                            <EmptyTitle>{t('No accesses yet')}</EmptyTitle>
                            <EmptyDescription>
                                {asManager
                                    ? t(
                                          'The super admin has not saved any login for this business yet.',
                                      )
                                    : t(
                                          'Save the logins of this business here so its account manager can work without asking for them.',
                                      )}
                            </EmptyDescription>
                        </EmptyHeader>
                        {addButton && <EmptyContent>{addButton}</EmptyContent>}
                    </Empty>
                ) : (
                    <>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <StatFigure
                                label={t('Saved logins')}
                                caption={t(':count types', {
                                    count: summary.types,
                                })}
                                value={String(accesses.length)}
                                icon={KeyRound}
                            />
                            <StatFigure
                                label={t('With a password')}
                                caption={t('Encrypted, masked until shown')}
                                value={String(summary.withPassword)}
                                icon={ShieldCheck}
                                tone="success"
                            />
                            <StatFigure
                                label={t('Last change')}
                                caption={
                                    summary.latest
                                        ? `${summary.latest.label}${
                                              summary.latest.updatedBy
                                                  ? ` · ${summary.latest.updatedBy}`
                                                  : ''
                                          }`
                                        : '—'
                                }
                                value={
                                    summary.latest?.updatedAt
                                        ? formatDateTime(
                                              summary.latest.updatedAt,
                                          )
                                        : '—'
                                }
                                mono={false}
                                icon={Clock}
                            />
                        </div>

                        <DataTableCard>
                            <DataTableCardToolbar>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative w-full max-w-sm sm:w-72">
                                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            className="h-9 w-full rounded-md border-input bg-card pl-9 text-sm shadow-xs"
                                            placeholder={t('Search a login…')}
                                            aria-label={t('Search a login…')}
                                            value={search}
                                            onChange={(event) =>
                                                setSearch(event.target.value)
                                            }
                                        />
                                    </div>
                                    <Select
                                        value={kind}
                                        onValueChange={(value) =>
                                            setKind(
                                                value as
                                                    AccessKind | typeof ALL,
                                            )
                                        }
                                    >
                                        <SelectTrigger
                                            className="h-9 w-48 bg-card text-sm shadow-xs"
                                            aria-label={t('Type')}
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={ALL}>
                                                {t('All types')} (
                                                {accesses.length})
                                            </SelectItem>
                                            {kinds
                                                .filter(
                                                    (each) => counts[each] > 0,
                                                )
                                                .map((each) => (
                                                    <SelectItem
                                                        key={each}
                                                        value={each}
                                                    >
                                                        {t(KIND_LABELS[each])} (
                                                        {counts[each]})
                                                    </SelectItem>
                                                ))}
                                        </SelectContent>
                                    </Select>
                                    {filtered && (
                                        <DataTableResetFiltersButton
                                            onReset={() => {
                                                setSearch('');
                                                setKind(ALL);
                                            }}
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
                                        'No login matches this search',
                                    )}
                                />
                            </DataTableCardTable>

                            <DataTableCardFooter>
                                <span>
                                    {t(
                                        visible.length === 1
                                            ? ':count login'
                                            : ':count logins',
                                        { count: visible.length },
                                    )}
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <LockKeyhole className="size-3.5" />
                                    {asManager
                                        ? t('Read only')
                                        : t('Its team never sees this page')}
                                </span>
                            </DataTableCardFooter>
                        </DataTableCard>
                    </>
                )}
            </div>

            {!asManager && (
                <>
                    <AccessDialog
                        businessId={business.id}
                        kinds={kinds}
                        access={editing}
                        onClose={() => setEditing(null)}
                    />
                    <DeleteAccessDialog
                        businessId={business.id}
                        access={deleting}
                        onClose={() => setDeleting(null)}
                    />
                </>
            )}
        </Layout>
    );
}

/** Icon tile, name, type and website, like a person cell on the team tables. */
function AccessName({ access }: { access: Access }) {
    const { t } = useTranslation();
    const Icon = KIND_ICONS[access.kind];

    return (
        <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                <Icon className="size-4" />
            </span>
            <div className="min-w-0">
                <p className="truncate font-medium">{access.label}</p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>{t(KIND_SINGULAR[access.kind])}</span>
                    {access.url && (
                        <>
                            <span aria-hidden>·</span>
                            <a
                                href={href(access.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-44 items-center gap-1 text-primary underline-offset-2 hover:underline"
                            >
                                <span className="truncate">
                                    {access.url.replace(/^https?:\/\//i, '')}
                                </span>
                                <ExternalLink className="size-3 flex-none" />
                            </a>
                        </>
                    )}
                </p>
            </div>
        </div>
    );
}

function RowActions({
    access,
    onEdit,
    onDelete,
}: {
    access: Access;
    onEdit: (access: Access) => void;
    onDelete: (access: Access) => void;
}) {
    const { t } = useTranslation();

    return (
        <div className="flex justify-end">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('Actions for :name', {
                            name: access.label,
                        })}
                    >
                        <MoreHorizontal />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onEdit(access)}>
                        <Pencil />
                        {t('Edit')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => onDelete(access)}
                    >
                        <Trash2 />
                        {t('Delete')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}

/** Copy to the clipboard, with a check mark for a moment as proof. */
function useCopy() {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);

    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            toast.error(t('Could not copy. Select the text and copy it.'));
        }
    };

    return { copied, copy };
}

function CopyButton({ value, label }: { value: string; label: string }) {
    const { copied, copy } = useCopy();

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 flex-none text-muted-foreground hover:text-foreground"
                    aria-label={label}
                    onClick={() => copy(value)}
                >
                    {copied ? <Check className="text-success" /> : <Copy />}
                </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

function CopyValue({ value }: { value: string }) {
    const { t } = useTranslation();

    return (
        <div className="flex max-w-64 items-center gap-1">
            <span className="truncate font-mono text-[13px]" title={value}>
                {value}
            </span>
            <CopyButton value={value} label={t('Copy login')} />
        </div>
    );
}

/** Masked until shown: a screen read over a shoulder gives nothing away. */
function SecretValue({ value }: { value: string }) {
    const { t } = useTranslation();
    const [shown, setShown] = useState(false);

    return (
        <div className="flex max-w-64 items-center gap-1">
            <span
                className={
                    shown
                        ? 'truncate font-mono text-[13px]'
                        : 'font-mono text-[13px] tracking-widest text-muted-foreground select-none'
                }
                title={shown ? value : undefined}
            >
                {shown ? value : '••••••••'}
            </span>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 flex-none text-muted-foreground hover:text-foreground"
                aria-label={shown ? t('Hide password') : t('Show password')}
                aria-pressed={shown}
                onClick={() => setShown((s) => !s)}
            >
                {shown ? <EyeOff /> : <Eye />}
            </Button>
            <CopyButton value={value} label={t('Copy password')} />
        </div>
    );
}

/** A label in the Team form's style: bold, with a red star when needed. */
function FormLabel({
    htmlFor,
    required = false,
    children,
}: {
    htmlFor: string;
    required?: boolean;
    children: string;
}) {
    return (
        <Label htmlFor={htmlFor} className="text-sm font-semibold">
            {children}
            {required && <span className="text-destructive"> *</span>}
        </Label>
    );
}

function AccessDialog({
    businessId,
    kinds,
    access,
    onClose,
}: {
    businessId: number;
    kinds: AccessKind[];
    access: Access | 'new' | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const isNew = access === 'new';
    const current = access !== null && access !== 'new' ? access : null;

    const form = useForm<AccessForm>(EMPTY_FORM);
    const [openedFor, setOpenedFor] = useState<Access | 'new' | null>(null);

    // Fill the form each time the dialog opens on a different access.
    if (access !== openedFor) {
        setOpenedFor(access);
        form.clearErrors();
        form.setData(
            current
                ? {
                      kind: current.kind,
                      label: current.label,
                      url: current.url ?? '',
                      login: current.login ?? '',
                      secret: current.secret ?? '',
                      notes: current.notes ?? '',
                  }
                : EMPTY_FORM,
        );
    }

    const submit = (event: FormEvent) => {
        event.preventDefault();

        const options = {
            preserveScroll: true,
            onSuccess: () => onClose(),
        };

        if (current) {
            form.patch(
                updateAccess({ business: businessId, access: current.id }).url,
                options,
            );
        } else {
            form.post(storeAccess(businessId).url, options);
        }
    };

    return (
        <Dialog
            open={access !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent className="gap-0 p-0 sm:max-w-2xl">
                <DialogHeader className="border-b px-6 py-5">
                    <DialogTitle className="flex items-center gap-2">
                        <KeyRound className="size-5 text-muted-foreground" />
                        {isNew ? t('Add access') : t('Edit access')}
                    </DialogTitle>
                    <DialogDescription>
                        {t(
                            'Saved encrypted. The account manager of this business can read it; its team cannot.',
                        )}
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={submit} className="flex flex-col">
                    <div className="max-h-[70vh] space-y-6 overflow-y-auto px-6 py-5">
                        <div className="grid gap-2">
                            <span className="text-sm font-semibold">
                                {t('Type')}
                            </span>
                            <div
                                role="radiogroup"
                                aria-label={t('Type')}
                                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                            >
                                {kinds.map((each) => {
                                    const Icon = KIND_ICONS[each];
                                    const selected = form.data.kind === each;

                                    return (
                                        <button
                                            key={each}
                                            type="button"
                                            role="radio"
                                            aria-checked={selected}
                                            onClick={() =>
                                                form.setData('kind', each)
                                            }
                                            className={cn(
                                                'flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                                                selected
                                                    ? 'border-primary bg-primary/5'
                                                    : 'border-border hover:bg-muted/50',
                                            )}
                                        >
                                            <Icon
                                                className={cn(
                                                    'mt-0.5 size-4 flex-none',
                                                    selected
                                                        ? 'text-primary'
                                                        : 'text-muted-foreground',
                                                )}
                                            />
                                            <span className="min-w-0">
                                                <span className="block text-sm font-medium">
                                                    {t(KIND_SINGULAR[each])}
                                                </span>
                                                <span className="block truncate text-xs text-muted-foreground">
                                                    {t(KIND_HINTS[each])}
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            <InputError message={form.errors.kind} />
                        </div>

                        <div className="grid gap-6 rounded-md border p-5 sm:grid-cols-2">
                            <div className="grid gap-1.5">
                                <FormLabel htmlFor="access-label" required>
                                    {t('Name')}
                                </FormLabel>
                                <Input
                                    id="access-label"
                                    required
                                    autoFocus
                                    placeholder={t('e.g. Sendit, CIH Bank')}
                                    value={form.data.label}
                                    onChange={(e) =>
                                        form.setData('label', e.target.value)
                                    }
                                    className="h-10"
                                />
                                <InputError message={form.errors.label} />
                            </div>
                            <div className="grid gap-1.5">
                                <FormLabel htmlFor="access-url">
                                    {t('Website')}
                                </FormLabel>
                                <Input
                                    id="access-url"
                                    inputMode="url"
                                    placeholder="app.sendit.ma"
                                    value={form.data.url}
                                    onChange={(e) =>
                                        form.setData('url', e.target.value)
                                    }
                                    className="h-10"
                                />
                                <InputError message={form.errors.url} />
                            </div>
                            <div className="grid gap-1.5">
                                <FormLabel htmlFor="access-login">
                                    {t('Login')}
                                </FormLabel>
                                <Input
                                    id="access-login"
                                    autoComplete="off"
                                    placeholder={t('Email, username or RIB')}
                                    value={form.data.login}
                                    onChange={(e) =>
                                        form.setData('login', e.target.value)
                                    }
                                    className="h-10"
                                />
                                <InputError message={form.errors.login} />
                            </div>
                            <div className="grid gap-1.5">
                                <FormLabel htmlFor="access-secret">
                                    {t('Password')}
                                </FormLabel>
                                <PasswordInput
                                    id="access-secret"
                                    autoComplete="new-password"
                                    value={form.data.secret}
                                    onChange={(e) =>
                                        form.setData('secret', e.target.value)
                                    }
                                />
                                <InputError message={form.errors.secret} />
                            </div>
                            <div className="grid gap-1.5 sm:col-span-2">
                                <FormLabel htmlFor="access-notes">
                                    {t('Notes')}
                                </FormLabel>
                                <Textarea
                                    id="access-notes"
                                    rows={3}
                                    placeholder={t(
                                        'PIN, security questions, who to call...',
                                    )}
                                    value={form.data.notes}
                                    onChange={(e) =>
                                        form.setData('notes', e.target.value)
                                    }
                                />
                                <InputError message={form.errors.notes} />
                            </div>
                        </div>
                    </div>

                    <DialogFooter className="gap-3 border-t px-6 py-4">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={form.processing}
                            onClick={onClose}
                        >
                            {t('Cancel')}
                        </Button>
                        <Button
                            type="submit"
                            disabled={form.processing}
                            className="min-w-[8.5rem]"
                        >
                            {form.processing && (
                                <LoaderCircle className="size-4 animate-spin" />
                            )}
                            {isNew ? t('Add access') : t('Save Changes')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function DeleteAccessDialog({
    businessId,
    access,
    onClose,
}: {
    businessId: number;
    access: Access | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [processing, setProcessing] = useState(false);

    const confirm = () => {
        if (!access) {
            return;
        }

        setProcessing(true);
        router.delete(
            destroyAccess({ business: businessId, access: access.id }).url,
            {
                preserveScroll: true,
                onSuccess: () => onClose(),
                onFinish: () => setProcessing(false),
            },
        );
    };

    return (
        <AlertDialog
            open={access !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('Delete :name?', { name: access?.label ?? '' })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t(
                            'The login and password are removed for good. The account manager will no longer see them.',
                        )}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={processing}>
                        {t('Cancel')}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        disabled={processing}
                        onClick={(event) => {
                            event.preventDefault();
                            confirm();
                        }}
                    >
                        {t('Delete')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
