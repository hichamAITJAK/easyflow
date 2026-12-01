import { Head, Link } from '@inertiajs/react';
import { Briefcase, Pencil, Plus } from 'lucide-react';
import Heading from '@/components/heading';
import { ledgerMoney } from '@/components/manager/ledger-table';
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
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { create, edit } from '@/routes/super-admin/account-managers';

export type AccountManagerSummary = {
    id: number;
    name: string;
    email: string;
    status: 'active' | 'invited' | 'disabled';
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

/**
 * The platform's account managers: who holds which businesses, how each
 * is paid, and what is owed to him today.
 */
export default function SuperAdminAccountManagersIndex({
    managers,
}: {
    managers: AccountManagerSummary[];
}) {
    const { t } = useTranslation();

    return (
        <SuperAdminLayout>
            <Head title={t('Account managers')} />

            <div className="space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <Heading
                        title={t('Account managers')}
                        description={t(
                            'Your staff who look after businesses. You pay them; the businesses do not see them in their team.',
                        )}
                    />
                    <Button
                        asChild
                        className="h-10 rounded-lg px-4 text-sm font-semibold"
                    >
                        <Link href={create()}>
                            <Plus />
                            {t('Add account manager')}
                        </Link>
                    </Button>
                </div>

                {managers.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Briefcase />
                            </EmptyMedia>
                            <EmptyTitle>
                                {t('No account manager yet')}
                            </EmptyTitle>
                            <EmptyDescription>
                                {t(
                                    'Create one, give him his businesses and set what he earns on each delivered order.',
                                )}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button asChild>
                                <Link href={create()}>
                                    <Plus />
                                    {t('Add account manager')}
                                </Link>
                            </Button>
                        </EmptyContent>
                    </Empty>
                ) : (
                    <div className="overflow-hidden rounded-xl border bg-card">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="pl-5">
                                        {t('Name')}
                                    </TableHead>
                                    <TableHead>{t('Businesses')}</TableHead>
                                    <TableHead>{t('Pay')}</TableHead>
                                    <TableHead className="text-right">
                                        {t('Owed')}
                                    </TableHead>
                                    <TableHead className="w-0 pr-5">
                                        <span className="sr-only">
                                            {t('Actions')}
                                        </span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {managers.map((manager) => (
                                    <TableRow key={manager.id}>
                                        <TableCell className="pl-5">
                                            <div className="grid gap-0.5">
                                                <span className="flex items-center gap-2 font-medium">
                                                    {manager.name}
                                                    {manager.status ===
                                                        'disabled' && (
                                                        <Badge variant="outline">
                                                            {t('Disabled')}
                                                        </Badge>
                                                    )}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    {manager.email}
                                                </span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {manager.businesses.length === 0 ? (
                                                <span className="text-muted-foreground">
                                                    {t('None yet')}
                                                </span>
                                            ) : (
                                                <div className="flex max-w-md flex-wrap gap-1.5">
                                                    {manager.businesses.map(
                                                        (business) => (
                                                            <Badge
                                                                key={
                                                                    business.business_id
                                                                }
                                                                variant="secondary"
                                                                className="font-medium"
                                                            >
                                                                {business.name}
                                                                {business.commission !==
                                                                    null && (
                                                                    <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                                                                        {ledgerMoney(
                                                                            Number(
                                                                                business.commission,
                                                                            ),
                                                                        )}
                                                                    </span>
                                                                )}
                                                            </Badge>
                                                        ),
                                                    )}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            {manager.payment_mode
                                                ? t(
                                                      PAYMENT_MODE_LABELS[
                                                          manager.payment_mode
                                                      ],
                                                  )
                                                : '—'}
                                            {manager.salary_amount !== null && (
                                                <span className="block text-xs text-muted-foreground tabular-nums">
                                                    {ledgerMoney(
                                                        Number(
                                                            manager.salary_amount,
                                                        ),
                                                    )}{' '}
                                                    MAD ·{' '}
                                                    {t(
                                                        manager.salary_period ===
                                                            'weekly'
                                                            ? 'per week'
                                                            : 'per month',
                                                    )}
                                                </span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right font-semibold whitespace-nowrap tabular-nums">
                                            {ledgerMoney(manager.owed)} MAD
                                        </TableCell>
                                        <TableCell className="pr-5">
                                            <Button
                                                asChild
                                                variant="outline"
                                                size="sm"
                                            >
                                                <Link href={edit(manager.id)}>
                                                    <Pencil />
                                                    {t('Open')}
                                                </Link>
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </div>
        </SuperAdminLayout>
    );
}
