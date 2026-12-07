import type { Errors } from '@inertiajs/core';
import { Form, Head, Link, router } from '@inertiajs/react';
import {
    ArrowLeft,
    Banknote,
    Building2,
    CircleCheck,
    IdCard,
    Loader2,
    PackageCheck,
    Plus,
    Trash2,
    Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { AvatarPanel } from '@/components/agent-form/avatar-panel';
import { ChoiceCard } from '@/components/agent-form/choice-card';
import { FormActionBar } from '@/components/agent-form/form-action-bar';
import {
    FormSection,
    SectionBadge,
} from '@/components/agent-form/form-section';
import { IdentityFields } from '@/components/agent-form/identity-fields';
import { SalaryFields } from '@/components/agent-form/salary-fields';
import Heading from '@/components/heading';
import InputError from '@/components/input-error';
import { LedgerTable, ledgerMoney } from '@/components/manager/ledger-table';
import type { LedgerEntry } from '@/components/manager/ledger-table';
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
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
    InputGroup,
    InputGroupAddon,
    InputGroupInput,
} from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { cn } from '@/lib/utils';
import type { CommissionPaymentMode, SalaryPeriod } from '@/types';
import { MANAGER_WORDS, managerRoutes } from './kind';
import type { ManagerKind } from './kind';
import type { AccountManagerSummary } from './index';
import { PAYMENT_MODE_LABELS } from './index';

type Manager = Omit<AccountManagerSummary, 'owed'> & { phone: string | null };

type BusinessRow = { key: string; business_id: string; commission: string };

let rowSeed = 0;
const newRow = (business_id = '', commission = ''): BusinessRow => ({
    key: `row-${rowSeed++}`,
    business_id,
    commission,
});

/**
 * Create or edit an account manager, in the same form a business's Team
 * page uses for its agents: who he is, how he is paid, and the businesses
 * he holds with what he earns on each delivered order. On an existing
 * manager the page also settles what is owed to him.
 */
export default function SuperAdminAccountManagerForm({
    manager,
    businesses,
    avatarOptions = [],
    ledger,
    kind = 'account',
}: {
    kind?: ManagerKind;
    manager: Manager | null;
    /** Businesses nobody holds yet, plus this manager's own. */
    businesses: { id: number; name: string }[];
    avatarOptions?: string[];
    ledger?: { owed: number; paid: number; entries: LedgerEntry[] };
}) {
    const { t } = useTranslation();
    const { index, store, update } = managerRoutes(kind);
    const words = MANAGER_WORDS[kind];
    const editing = manager !== null;
    const formProps = editing ? update.form(manager.id) : store.form();

    const [paymentMode, setPaymentMode] = useState<CommissionPaymentMode>(
        manager?.payment_mode ?? 'commission',
    );
    const [salaryAmount, setSalaryAmount] = useState(
        manager?.salary_amount ?? '',
    );
    const [salaryPeriod, setSalaryPeriod] = useState<SalaryPeriod>(
        manager?.salary_period ?? 'monthly',
    );
    const [rows, setRows] = useState<BusinessRow[]>(() =>
        manager && manager.businesses.length > 0
            ? manager.businesses.map((business) =>
                  newRow(
                      String(business.business_id),
                      business.commission ?? '',
                  ),
              )
            : [newRow()],
    );

    const setRow = (key: string, changes: Partial<BusinessRow>) =>
        setRows((current) =>
            current.map((row) =>
                row.key === key ? { ...row, ...changes } : row,
            ),
        );

    const paysSalary = paymentMode !== 'commission';
    const paysCommission = paymentMode !== 'salary';
    const chosen = new Set(rows.map((row) => row.business_id));
    const canAddRow = rows.length < businesses.length;
    const backToList = () => router.get(index());

    return (
        <SuperAdminLayout fullWidth={editing}>
            <Head title={editing ? manager.name : t(words.add)} />

            <div className="space-y-8">
                <div className="space-y-4">
                    <Link
                        href={index()}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" />
                        {t(words.back)}
                    </Link>

                    <div className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-center">
                        <div className="flex items-center gap-3">
                            <Heading
                                className="mb-0"
                                title={
                                    editing
                                        ? t('Edit :name', {
                                              name: manager.name,
                                          })
                                        : t(words.add)
                                }
                                description={t(words.formDescription)}
                            />
                            <Badge
                                variant="outline"
                                className="mt-1 self-start"
                            >
                                {t(words.one)}
                            </Badge>
                        </div>
                    </div>
                </div>

                {editing && ledger && (
                    <PaySection kind={kind} manager={manager} ledger={ledger} />
                )}

                <Form
                    {...formProps}
                    options={{ preserveScroll: true }}
                    className="flex min-h-0 flex-1 flex-col"
                >
                    {({ processing, errors }) => (
                        <>
                            <input
                                type="hidden"
                                name="payment_mode"
                                value={paymentMode}
                            />
                            {paysSalary && (
                                <input
                                    type="hidden"
                                    name="salary_period"
                                    value={salaryPeriod}
                                />
                            )}

                            <div className="space-y-6">
                                <FormSection
                                    icon={IdCard}
                                    title={t('General & Profile')}
                                    description={t(
                                        'Identity, contact information, and account credentials.',
                                    )}
                                >
                                    <div className="grid gap-6 rounded-md border p-5 md:grid-cols-[16rem_1fr]">
                                        <AvatarPanel
                                            avatarUrl={manager?.avatar}
                                            avatarOptions={avatarOptions}
                                        />
                                        <div className="md:border-l md:pl-6">
                                            <IdentityFields
                                                user={manager}
                                                isEditing={editing}
                                                errors={errors}
                                            />
                                        </div>
                                    </div>
                                </FormSection>

                                <FormSection
                                    icon={Wallet}
                                    title={t('Compensation Structure')}
                                    description={t(
                                        'A salary, a commission on each delivered order, or both.',
                                    )}
                                    badge={
                                        <SectionBadge>
                                            {t(
                                                PAYMENT_MODE_LABELS[
                                                    paymentMode
                                                ],
                                            )}
                                        </SectionBadge>
                                    }
                                >
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                        <ChoiceCard
                                            selected={paymentMode === 'salary'}
                                            onSelect={() =>
                                                setPaymentMode('salary')
                                            }
                                            title={t('Fixed Salary')}
                                            description={t(
                                                'Fixed periodic compensation, whatever his businesses deliver.',
                                            )}
                                        />
                                        <ChoiceCard
                                            selected={
                                                paymentMode === 'commission'
                                            }
                                            onSelect={() =>
                                                setPaymentMode('commission')
                                            }
                                            title={t('Per-Order Commission')}
                                            description={t(
                                                'A fixed amount for every order his businesses deliver, set per business below.',
                                            )}
                                        />
                                        <ChoiceCard
                                            selected={
                                                paymentMode ===
                                                'salary_and_commission'
                                            }
                                            onSelect={() =>
                                                setPaymentMode(
                                                    'salary_and_commission',
                                                )
                                            }
                                            title={t('Salary + Commission')}
                                            description={t(
                                                'A fixed salary, plus a commission for every order on top of it.',
                                            )}
                                        />
                                    </div>
                                    <InputError message={errors.payment_mode} />

                                    {paysSalary && (
                                        <div className="border-t pt-4">
                                            <SalaryFields
                                                amount={salaryAmount}
                                                onAmountChange={setSalaryAmount}
                                                period={salaryPeriod}
                                                onPeriodChange={setSalaryPeriod}
                                                errors={errors}
                                            />
                                        </div>
                                    )}
                                </FormSection>

                                <FormSection
                                    icon={Building2}
                                    title={t('Businesses')}
                                    description={
                                        paysCommission
                                            ? t(words.businessesPaid)
                                            : t(words.businesses)
                                    }
                                    badge={
                                        <SectionBadge>
                                            {t(':count businesses', {
                                                count: rows.filter(
                                                    (row) =>
                                                        row.business_id !== '',
                                                ).length,
                                            })}
                                        </SectionBadge>
                                    }
                                >
                                    {businesses.length === 0 ? (
                                        <p className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                                            {t(words.allTaken)}
                                        </p>
                                    ) : (
                                        <div className="space-y-3">
                                            {rows.map((row, position) => (
                                                <div
                                                    key={row.key}
                                                    className="flex flex-wrap items-end gap-3"
                                                >
                                                    <div className="grid min-w-0 flex-[1_1_220px] gap-1.5">
                                                        <Label
                                                            htmlFor={`${row.key}-business`}
                                                            className={cn(
                                                                'text-sm font-semibold',
                                                                position > 0 &&
                                                                    'sr-only',
                                                            )}
                                                        >
                                                            {t('Business')}
                                                        </Label>
                                                        <Select
                                                            name={`businesses[${position}][business_id]`}
                                                            value={
                                                                row.business_id
                                                            }
                                                            onValueChange={(
                                                                value,
                                                            ) =>
                                                                setRow(
                                                                    row.key,
                                                                    {
                                                                        business_id:
                                                                            value,
                                                                    },
                                                                )
                                                            }
                                                        >
                                                            <SelectTrigger
                                                                id={`${row.key}-business`}
                                                                className="h-10 w-full"
                                                            >
                                                                <SelectValue
                                                                    placeholder={t(
                                                                        'Choose a business',
                                                                    )}
                                                                />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {businesses
                                                                    .filter(
                                                                        (
                                                                            business,
                                                                        ) =>
                                                                            String(
                                                                                business.id,
                                                                            ) ===
                                                                                row.business_id ||
                                                                            !chosen.has(
                                                                                String(
                                                                                    business.id,
                                                                                ),
                                                                            ),
                                                                    )
                                                                    .map(
                                                                        (
                                                                            business,
                                                                        ) => (
                                                                            <SelectItem
                                                                                key={
                                                                                    business.id
                                                                                }
                                                                                value={String(
                                                                                    business.id,
                                                                                )}
                                                                            >
                                                                                {
                                                                                    business.name
                                                                                }
                                                                            </SelectItem>
                                                                        ),
                                                                    )}
                                                            </SelectContent>
                                                        </Select>
                                                        <InputError
                                                            message={
                                                                errors[
                                                                    `businesses.${position}.business_id`
                                                                ]
                                                            }
                                                        />
                                                    </div>
                                                    {paysCommission && (
                                                        <div className="grid w-[200px] flex-none gap-1.5">
                                                            <Label
                                                                htmlFor={`${row.key}-commission`}
                                                                className={cn(
                                                                    'text-sm font-semibold',
                                                                    position >
                                                                        0 &&
                                                                        'sr-only',
                                                                )}
                                                            >
                                                                {t(
                                                                    'Per delivered order',
                                                                )}
                                                            </Label>
                                                            <InputGroup>
                                                                <InputGroupInput
                                                                    id={`${row.key}-commission`}
                                                                    name={`businesses[${position}][commission]`}
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0"
                                                                    value={
                                                                        row.commission
                                                                    }
                                                                    onChange={(
                                                                        event,
                                                                    ) =>
                                                                        setRow(
                                                                            row.key,
                                                                            {
                                                                                commission:
                                                                                    event
                                                                                        .target
                                                                                        .value,
                                                                            },
                                                                        )
                                                                    }
                                                                    placeholder="0.00"
                                                                />
                                                                <InputGroupAddon align="inline-end">
                                                                    MAD
                                                                </InputGroupAddon>
                                                            </InputGroup>
                                                            <InputError
                                                                message={
                                                                    errors[
                                                                        `businesses.${position}.commission`
                                                                    ]
                                                                }
                                                            />
                                                        </div>
                                                    )}
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-10 flex-none text-muted-foreground"
                                                        aria-label={t(
                                                            'Remove business',
                                                        )}
                                                        onClick={() =>
                                                            setRows((current) =>
                                                                current.filter(
                                                                    (other) =>
                                                                        other.key !==
                                                                        row.key,
                                                                ),
                                                            )
                                                        }
                                                    >
                                                        <Trash2 />
                                                    </Button>
                                                </div>
                                            ))}

                                            <InputError
                                                message={errors.businesses}
                                            />

                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                disabled={!canAddRow}
                                                onClick={() =>
                                                    setRows((current) => [
                                                        ...current,
                                                        newRow(),
                                                    ])
                                                }
                                            >
                                                <Plus />
                                                {t('Add business')}
                                            </Button>
                                        </div>
                                    )}
                                </FormSection>
                            </div>

                            <FormActionBar
                                processing={processing}
                                isEditing={editing}
                                createLabel={t(words.create)}
                                onCancel={backToList}
                            />
                        </>
                    )}
                </Form>
            </div>
        </SuperAdminLayout>
    );
}

/**
 * What the platform owes this manager, with the two ways to settle it:
 * pay out everything owed, or record a salary paid. Then every line behind
 * it, across the whole page width.
 */
function PaySection({
    kind,
    manager,
    ledger,
}: {
    kind: ManagerKind;
    manager: Manager;
    ledger: { owed: number; paid: number; entries: LedgerEntry[] };
}) {
    const { t } = useTranslation();
    const { payout, salary: recordSalary } = managerRoutes(kind);
    const [confirming, setConfirming] = useState(false);
    const [paying, setPaying] = useState(false);
    const [salaryAmount, setSalaryAmount] = useState('');
    const [salaryNote, setSalaryNote] = useState('');
    const [salaryErrors, setSalaryErrors] = useState<Errors>({});
    const [recording, setRecording] = useState(false);

    const delivered = ledger.entries.filter(
        (entry) => entry.type === 'commission',
    ).length;

    const payOut = () => {
        setPaying(true);
        router.post(
            payout(manager.id).url,
            {},
            {
                preserveScroll: true,
                onFinish: () => {
                    setPaying(false);
                    setConfirming(false);
                },
            },
        );
    };

    const submitSalary = (event: React.FormEvent) => {
        event.preventDefault();
        setRecording(true);
        setSalaryErrors({});
        router.post(
            recordSalary(manager.id).url,
            { amount: salaryAmount, note: salaryNote || null },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setSalaryAmount('');
                    setSalaryNote('');
                },
                onError: (formErrors) => setSalaryErrors(formErrors),
                onFinish: () => setRecording(false),
            },
        );
    };

    return (
        <section className="space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">
                {t('Commissions')}
            </h2>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatFigure
                    label={t('Owed to him')}
                    caption={t('Not paid yet, all his businesses')}
                    value={ledgerMoney(ledger.owed)}
                    unit="MAD"
                    icon={Wallet}
                    tone={ledger.owed > 0 ? 'destructive' : undefined}
                    action={
                        <Button
                            type="button"
                            size="sm"
                            disabled={ledger.owed <= 0 || paying}
                            onClick={() => setConfirming(true)}
                        >
                            {t('Mark as paid')}
                        </Button>
                    }
                />
                <StatFigure
                    label={t('Already paid')}
                    caption={t('Sent to him so far')}
                    value={ledgerMoney(ledger.paid)}
                    unit="MAD"
                    icon={CircleCheck}
                    tone={ledger.paid > 0 ? 'success' : undefined}
                />
                <StatFigure
                    label={t('Delivered orders')}
                    caption={t('That earned him a commission')}
                    value={String(delivered)}
                    icon={PackageCheck}
                />
                <StatFigure
                    label={t('Paid by')}
                    caption={
                        manager.salary_amount !== null
                            ? `${ledgerMoney(Number(manager.salary_amount))} MAD · ${t(
                                  manager.salary_period === 'weekly'
                                      ? 'per week'
                                      : 'per month',
                              )}`
                            : t(':count businesses', {
                                  count: manager.businesses.length,
                              })
                    }
                    value={
                        manager.payment_mode
                            ? t(PAYMENT_MODE_LABELS[manager.payment_mode])
                            : '—'
                    }
                    mono={false}
                    icon={Banknote}
                />
            </div>

            <form
                onSubmit={submitSalary}
                className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4 shadow-xs"
            >
                <div className="mr-auto flex min-w-56 items-center gap-3 self-center">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                        <Banknote className="size-[18px]" />
                    </span>
                    <div>
                        <p className="text-sm font-medium">
                            {t('Record a salary paid')}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {t('It is added to his lines as already paid.')}
                        </p>
                    </div>
                </div>
                <Field className="w-40">
                    <Label htmlFor="am-salary-paid">
                        {t('Salary paid (MAD)')}
                    </Label>
                    <Input
                        id="am-salary-paid"
                        inputMode="decimal"
                        value={salaryAmount}
                        onChange={(event) =>
                            setSalaryAmount(
                                event.target.value.replace(',', '.'),
                            )
                        }
                        required
                        placeholder="0.00"
                        className="h-9 font-mono tabular-nums"
                    />
                </Field>
                <Field className="w-full sm:w-72">
                    <Label htmlFor="am-salary-note">{t('Note')}</Label>
                    <Input
                        id="am-salary-note"
                        value={salaryNote}
                        maxLength={255}
                        onChange={(event) => setSalaryNote(event.target.value)}
                        placeholder={t('e.g. December salary')}
                        className="h-9"
                    />
                </Field>
                <Button
                    type="submit"
                    variant="outline"
                    className="h-9"
                    disabled={recording}
                >
                    {recording && <Loader2 className="animate-spin" />}
                    {t('Record salary')}
                </Button>
                {salaryErrors.amount && (
                    <div className="basis-full">
                        <InputError message={salaryErrors.amount} />
                    </div>
                )}
            </form>

            <LedgerTable entries={ledger.entries} />

            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('Mark :amount MAD as paid?', {
                                amount: ledgerMoney(ledger.owed),
                            })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t(
                                'Every line not paid yet is marked as paid today. This cannot be undone here, so do it once the money has really been sent.',
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('Not yet')}</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={paying}
                            onClick={(event) => {
                                event.preventDefault();
                                payOut();
                            }}
                        >
                            {paying && <Loader2 className="animate-spin" />}
                            {t('Mark as paid')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
