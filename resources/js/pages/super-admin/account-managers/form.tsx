import type { Errors } from '@inertiajs/core';
import { Head, Link, router } from '@inertiajs/react';
import {
    ArrowLeft,
    Building2,
    Loader2,
    Plus,
    Trash2,
    UserCog,
    Wallet,
} from 'lucide-react';
import { useState } from 'react';
import Heading from '@/components/heading';
import InputError from '@/components/input-error';
import { LedgerTable, ledgerMoney } from '@/components/manager/ledger-table';
import type { LedgerEntry } from '@/components/manager/ledger-table';
import PasswordInput from '@/components/password-input';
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
import { Button } from '@/components/ui/button';
import { Field, FieldDescription } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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
import {
    index,
    payout,
    salary as recordSalary,
    store,
    update,
} from '@/routes/super-admin/account-managers';
import type { AccountManagerSummary } from './index';
import { PAYMENT_MODE_LABELS } from './index';

type Manager = Omit<AccountManagerSummary, 'owed'> & { phone: string | null };

type BusinessRow = { key: string; business_id: string; commission: string };

type FormState = {
    name: string;
    email: string;
    phone: string;
    password: string;
    password_confirmation: string;
    status: 'active' | 'disabled';
    payment_mode: 'salary' | 'commission' | 'salary_and_commission';
    salary_amount: string;
    salary_period: 'weekly' | 'monthly';
    businesses: BusinessRow[];
};

let rowSeed = 0;
const newRow = (business_id = '', commission = ''): BusinessRow => ({
    key: `row-${rowSeed++}`,
    business_id,
    commission,
});

/**
 * Create or edit an account manager: who he is, how he is paid, and the
 * businesses he holds with what he earns on each delivered order. On an
 * existing manager the same page settles what is owed to him.
 */
export default function SuperAdminAccountManagerForm({
    manager,
    businesses,
    ledger,
}: {
    manager: Manager | null;
    /** Businesses nobody holds yet, plus this manager's own. */
    businesses: { id: number; name: string }[];
    ledger?: { owed: number; paid: number; entries: LedgerEntry[] };
}) {
    const { t } = useTranslation();
    const editing = manager !== null;

    const [form, setForm] = useState<FormState>(() => ({
        name: manager?.name ?? '',
        email: manager?.email ?? '',
        phone: manager?.phone ?? '',
        password: '',
        password_confirmation: '',
        status: manager?.status === 'disabled' ? 'disabled' : 'active',
        payment_mode: manager?.payment_mode ?? 'commission',
        salary_amount: manager?.salary_amount ?? '',
        salary_period: manager?.salary_period ?? 'monthly',
        businesses:
            manager && manager.businesses.length > 0
                ? manager.businesses.map((business) =>
                      newRow(
                          String(business.business_id),
                          business.commission ?? '',
                      ),
                  )
                : [newRow()],
    }));
    const [processing, setProcessing] = useState(false);
    const [errors, setErrors] = useState<Errors>({});

    const set = (changes: Partial<FormState>) =>
        setForm((current) => ({ ...current, ...changes }));

    const setRow = (key: string, changes: Partial<BusinessRow>) =>
        set({
            businesses: form.businesses.map((row) =>
                row.key === key ? { ...row, ...changes } : row,
            ),
        });

    const paysSalary = form.payment_mode !== 'commission';
    const paysCommission = form.payment_mode !== 'salary';
    const chosen = new Set(form.businesses.map((row) => row.business_id));
    const canAddRow = form.businesses.length < businesses.length;

    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        setProcessing(true);
        setErrors({});

        const payload = {
            name: form.name,
            email: form.email,
            phone: form.phone || null,
            password: form.password || null,
            password_confirmation: form.password_confirmation || null,
            ...(editing ? { status: form.status } : {}),
            payment_mode: form.payment_mode,
            salary_amount: paysSalary ? form.salary_amount : null,
            salary_period: paysSalary ? form.salary_period : null,
            businesses: form.businesses
                .filter((row) => row.business_id !== '')
                .map((row) => ({
                    business_id: Number(row.business_id),
                    commission:
                        paysCommission && row.commission !== ''
                            ? row.commission
                            : null,
                })),
        };

        const options = {
            preserveScroll: true,
            onError: (formErrors: Errors) => setErrors(formErrors),
            onFinish: () => setProcessing(false),
        };

        if (editing) {
            router.patch(update(manager.id).url, payload, options);
        } else {
            router.post(store().url, payload, options);
        }
    };

    return (
        <SuperAdminLayout>
            <Head title={editing ? manager.name : t('Add account manager')} />

            <div className="mx-auto max-w-3xl space-y-6">
                <Link
                    href={index()}
                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="size-4" />
                    {t('Back to account managers')}
                </Link>

                <Heading
                    title={editing ? manager.name : t('Add account manager')}
                    description={t(
                        'He works in the businesses you give him as their admin. You pay him; they do not see him in their team.',
                    )}
                />

                {editing && ledger && (
                    <PaySection managerId={manager.id} ledger={ledger} />
                )}

                <form onSubmit={submit} className="space-y-10">
                    {/* ---------------- who he is ---------------- */}
                    <section>
                        <SectionTitle icon={<UserCog className="size-5" />}>
                            {t('Account')}
                        </SectionTitle>
                        <div className="grid gap-6 sm:grid-cols-2">
                            <Field>
                                <Label htmlFor="am-name">
                                    {t('Full name')} <Required />
                                </Label>
                                <Input
                                    id="am-name"
                                    value={form.name}
                                    onChange={(event) =>
                                        set({ name: event.target.value })
                                    }
                                    required
                                    className="h-10"
                                />
                                <InputError message={errors.name} />
                            </Field>
                            <Field>
                                <Label htmlFor="am-email">
                                    {t('Email')} <Required />
                                </Label>
                                <Input
                                    id="am-email"
                                    type="email"
                                    value={form.email}
                                    onChange={(event) =>
                                        set({ email: event.target.value })
                                    }
                                    required
                                    autoComplete="off"
                                    className="h-10"
                                />
                                <InputError message={errors.email} />
                            </Field>
                            <Field>
                                <Label htmlFor="am-phone">{t('Phone')}</Label>
                                <Input
                                    id="am-phone"
                                    inputMode="tel"
                                    value={form.phone}
                                    onChange={(event) =>
                                        set({ phone: event.target.value })
                                    }
                                    placeholder="+212 6 00 00 00 00"
                                    className="h-10"
                                />
                                <InputError message={errors.phone} />
                            </Field>
                            {editing && (
                                <Field>
                                    <Label htmlFor="am-status">
                                        {t('Access')}
                                    </Label>
                                    <Select
                                        value={form.status}
                                        onValueChange={(value) =>
                                            set({
                                                status: value as FormState['status'],
                                            })
                                        }
                                    >
                                        <SelectTrigger
                                            id="am-status"
                                            className="h-10 w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="active">
                                                {t('Can sign in')}
                                            </SelectItem>
                                            <SelectItem value="disabled">
                                                {t('Disabled')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputError message={errors.status} />
                                </Field>
                            )}
                            <Field>
                                <Label htmlFor="am-password">
                                    {editing
                                        ? t('New password')
                                        : t('Password')}{' '}
                                    {!editing && <Required />}
                                </Label>
                                <PasswordInput
                                    id="am-password"
                                    value={form.password}
                                    onChange={(event) =>
                                        set({ password: event.target.value })
                                    }
                                    required={!editing}
                                    autoComplete="new-password"
                                />
                                {editing && (
                                    <FieldDescription>
                                        {t(
                                            'Leave empty to keep his current password.',
                                        )}
                                    </FieldDescription>
                                )}
                                <InputError message={errors.password} />
                            </Field>
                            <Field>
                                <Label htmlFor="am-password-confirm">
                                    {t('Confirm password')}{' '}
                                    {!editing && <Required />}
                                </Label>
                                <PasswordInput
                                    id="am-password-confirm"
                                    value={form.password_confirmation}
                                    onChange={(event) =>
                                        set({
                                            password_confirmation:
                                                event.target.value,
                                        })
                                    }
                                    required={!editing || form.password !== ''}
                                    autoComplete="new-password"
                                />
                            </Field>
                        </div>
                    </section>

                    {/* ---------------- how he is paid ---------------- */}
                    <section>
                        <SectionTitle icon={<Wallet className="size-5" />}>
                            {t('Pay')}
                        </SectionTitle>
                        <div className="grid gap-6 sm:grid-cols-3">
                            <Field>
                                <Label htmlFor="am-mode">
                                    {t('Paid by')} <Required />
                                </Label>
                                <Select
                                    value={form.payment_mode}
                                    onValueChange={(value) =>
                                        set({
                                            payment_mode:
                                                value as FormState['payment_mode'],
                                        })
                                    }
                                >
                                    <SelectTrigger
                                        id="am-mode"
                                        className="h-10 w-full"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(
                                            PAYMENT_MODE_LABELS,
                                        ).map(([value, label]) => (
                                            <SelectItem
                                                key={value}
                                                value={value}
                                            >
                                                {t(label)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <InputError message={errors.payment_mode} />
                            </Field>
                            {paysSalary && (
                                <>
                                    <Field>
                                        <Label htmlFor="am-salary">
                                            {t('Salary (MAD)')} <Required />
                                        </Label>
                                        <Input
                                            id="am-salary"
                                            inputMode="decimal"
                                            value={form.salary_amount}
                                            onChange={(event) =>
                                                set({
                                                    salary_amount:
                                                        event.target.value.replace(
                                                            ',',
                                                            '.',
                                                        ),
                                                })
                                            }
                                            required
                                            className="h-10 tabular-nums"
                                        />
                                        <InputError
                                            message={errors.salary_amount}
                                        />
                                    </Field>
                                    <Field>
                                        <Label htmlFor="am-period">
                                            {t('Every')} <Required />
                                        </Label>
                                        <Select
                                            value={form.salary_period}
                                            onValueChange={(value) =>
                                                set({
                                                    salary_period:
                                                        value as FormState['salary_period'],
                                                })
                                            }
                                        >
                                            <SelectTrigger
                                                id="am-period"
                                                className="h-10 w-full"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="monthly">
                                                    {t('Month')}
                                                </SelectItem>
                                                <SelectItem value="weekly">
                                                    {t('Week')}
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <InputError
                                            message={errors.salary_period}
                                        />
                                    </Field>
                                </>
                            )}
                        </div>
                    </section>

                    {/* ---------------- his businesses ---------------- */}
                    <section>
                        <SectionTitle icon={<Building2 className="size-5" />}>
                            {t('Businesses')}
                        </SectionTitle>
                        <p className="mb-4 text-sm text-muted-foreground">
                            {paysCommission
                                ? t(
                                      'Give him his businesses and what he earns on each of their delivered orders. A business can have one account manager only.',
                                  )
                                : t(
                                      'Give him his businesses. A business can have one account manager only.',
                                  )}
                        </p>

                        {businesses.length === 0 ? (
                            <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                                {t(
                                    'Every business already has an account manager.',
                                )}
                            </p>
                        ) : (
                            <div className="space-y-3">
                                {form.businesses.map((row, position) => (
                                    <div
                                        key={row.key}
                                        className="flex flex-wrap items-end gap-3"
                                    >
                                        <Field className="min-w-0 flex-[1_1_220px]">
                                            <Label
                                                htmlFor={`${row.key}-business`}
                                                className={
                                                    position > 0
                                                        ? 'sr-only'
                                                        : undefined
                                                }
                                            >
                                                {t('Business')}
                                            </Label>
                                            <Select
                                                value={row.business_id}
                                                onValueChange={(value) =>
                                                    setRow(row.key, {
                                                        business_id: value,
                                                    })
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
                                                            (business) =>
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
                                                        .map((business) => (
                                                            <SelectItem
                                                                key={
                                                                    business.id
                                                                }
                                                                value={String(
                                                                    business.id,
                                                                )}
                                                            >
                                                                {business.name}
                                                            </SelectItem>
                                                        ))}
                                                </SelectContent>
                                            </Select>
                                            <InputError
                                                message={
                                                    errors[
                                                        `businesses.${position}.business_id`
                                                    ]
                                                }
                                            />
                                        </Field>
                                        {paysCommission && (
                                            <Field className="w-[180px] flex-none">
                                                <Label
                                                    htmlFor={`${row.key}-commission`}
                                                    className={
                                                        position > 0
                                                            ? 'sr-only'
                                                            : undefined
                                                    }
                                                >
                                                    {t(
                                                        'Per delivered order (MAD)',
                                                    )}
                                                </Label>
                                                <Input
                                                    id={`${row.key}-commission`}
                                                    inputMode="decimal"
                                                    value={row.commission}
                                                    onChange={(event) =>
                                                        setRow(row.key, {
                                                            commission:
                                                                event.target.value.replace(
                                                                    ',',
                                                                    '.',
                                                                ),
                                                        })
                                                    }
                                                    placeholder="0.00"
                                                    className="h-10 tabular-nums"
                                                />
                                                <InputError
                                                    message={
                                                        errors[
                                                            `businesses.${position}.commission`
                                                        ]
                                                    }
                                                />
                                            </Field>
                                        )}
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="size-10 flex-none text-muted-foreground"
                                            aria-label={t('Remove business')}
                                            onClick={() =>
                                                set({
                                                    businesses:
                                                        form.businesses.filter(
                                                            (other) =>
                                                                other.key !==
                                                                row.key,
                                                        ),
                                                })
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    </div>
                                ))}

                                <InputError message={errors.businesses} />

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={!canAddRow}
                                    onClick={() =>
                                        set({
                                            businesses: [
                                                ...form.businesses,
                                                newRow(),
                                            ],
                                        })
                                    }
                                >
                                    <Plus />
                                    {t('Add business')}
                                </Button>
                            </div>
                        )}
                    </section>

                    <div className="flex items-center justify-end gap-3 border-t pt-6">
                        <Button type="button" variant="outline" asChild>
                            <Link href={index()}>{t('Cancel')}</Link>
                        </Button>
                        <Button
                            type="submit"
                            disabled={processing}
                            className="gap-2 px-5"
                        >
                            {processing && (
                                <Loader2 className="size-4 animate-spin" />
                            )}
                            {editing
                                ? t('Save changes')
                                : t('Create account manager')}
                        </Button>
                    </div>
                </form>
            </div>
        </SuperAdminLayout>
    );
}

/**
 * What the platform owes this manager, with the two ways to settle it:
 * pay out everything owed, or record a salary paid.
 */
function PaySection({
    managerId,
    ledger,
}: {
    managerId: number;
    ledger: { owed: number; paid: number; entries: LedgerEntry[] };
}) {
    const { t } = useTranslation();
    const [confirming, setConfirming] = useState(false);
    const [paying, setPaying] = useState(false);
    const [salaryAmount, setSalaryAmount] = useState('');
    const [salaryNote, setSalaryNote] = useState('');
    const [salaryErrors, setSalaryErrors] = useState<Errors>({});
    const [recording, setRecording] = useState(false);

    const payOut = () => {
        setPaying(true);
        router.post(
            payout(managerId).url,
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
            recordSalary(managerId).url,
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
        <div className="space-y-4">
            <section className="space-y-4 rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
                    <div>
                        <p className="text-xs text-muted-foreground">
                            {t('Owed to him')}
                        </p>
                        <p className="text-2xl leading-tight font-bold tabular-nums">
                            {ledgerMoney(ledger.owed)}{' '}
                            <span className="text-sm font-medium text-muted-foreground">
                                MAD
                            </span>
                        </p>
                    </div>
                    <div>
                        <p className="text-xs text-muted-foreground">
                            {t('Already paid')}
                        </p>
                        <p className="text-2xl leading-tight font-bold text-muted-foreground tabular-nums">
                            {ledgerMoney(ledger.paid)}{' '}
                            <span className="text-sm font-medium">MAD</span>
                        </p>
                    </div>
                    <Button
                        type="button"
                        className="ml-auto"
                        disabled={ledger.owed <= 0 || paying}
                        onClick={() => setConfirming(true)}
                    >
                        {t('Mark as paid')}
                    </Button>
                </div>

                <form
                    onSubmit={submitSalary}
                    className="grid items-end gap-3 border-t pt-4 sm:grid-cols-[160px_minmax(0,1fr)_auto]"
                >
                    <Field>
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
                            className="h-10 tabular-nums"
                        />
                    </Field>
                    <Field>
                        <Label htmlFor="am-salary-note">{t('Note')}</Label>
                        <Input
                            id="am-salary-note"
                            value={salaryNote}
                            maxLength={255}
                            onChange={(event) =>
                                setSalaryNote(event.target.value)
                            }
                            placeholder={t('e.g. December salary')}
                            className="h-10"
                        />
                    </Field>
                    <Button
                        type="submit"
                        variant="outline"
                        className="h-10"
                        disabled={recording}
                    >
                        {recording && <Loader2 className="animate-spin" />}
                        {t('Record salary')}
                    </Button>
                    <div className="sm:col-span-3">
                        <InputError message={salaryErrors.amount} />
                    </div>
                </form>
            </section>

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
        </div>
    );
}

function SectionTitle({
    icon,
    children,
}: {
    icon: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className="mb-6 flex items-center gap-2 border-b pb-2 text-muted-foreground">
            {icon}
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {children}
            </h2>
        </div>
    );
}

function Required() {
    return <span className="text-destructive">*</span>;
}
