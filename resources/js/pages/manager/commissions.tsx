import { Head } from '@inertiajs/react';
import {
    DataTableCard,
    DataTableCardTable,
} from '@/components/data-table/data-table-card';
import Heading from '@/components/heading';
import { LedgerTable, ledgerMoney } from '@/components/manager/ledger-table';
import type { LedgerEntry } from '@/components/manager/ledger-table';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useTranslation } from '@/hooks/use-translation';
import ManagerLayout from '@/layouts/manager/layout';

type Pay = {
    mode: 'salary' | 'commission' | 'salary_and_commission' | null;
    salaryAmount: string | null;
    salaryPeriod: 'weekly' | 'monthly' | null;
};

type BusinessEarnings = {
    id: number;
    name: string;
    /** His current amount per delivered order; null once the business left him. */
    rate: number | null;
    orders: number;
    earned: number;
    owed: number;
};

/**
 * What the platform owes the account manager and has already paid him.
 */
export default function ManagerCommissions({
    pay,
    totals,
    businesses,
    entries,
}: {
    pay: Pay;
    totals: { owed: number; paid: number };
    businesses: BusinessEarnings[];
    entries: LedgerEntry[];
}) {
    const { t } = useTranslation();

    const paysCommission = pay.mode !== 'salary';
    const paysSalary = pay.mode !== null && pay.mode !== 'commission';

    return (
        <ManagerLayout fullWidth>
            <Head title={t('My commissions')} />

            <div className="space-y-8">
                <Heading
                    title={t('My commissions')}
                    description={
                        paysCommission
                            ? t(
                                  'You earn an amount on every delivered order of your businesses. An order that comes back takes it back.',
                              )
                            : t('You are paid a fixed salary.')
                    }
                />

                <dl className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
                    <div className="bg-card px-5 py-4">
                        <dt className="text-xs text-muted-foreground">
                            {t('Owed to you')}
                        </dt>
                        <dd className="mt-1 text-2xl leading-tight font-bold tabular-nums">
                            {ledgerMoney(totals.owed)}{' '}
                            <span className="text-sm font-medium text-muted-foreground">
                                MAD
                            </span>
                        </dd>
                        {totals.owed < 0 && (
                            <p className="mt-1 text-xs text-destructive-text">
                                {t(
                                    'Returned orders you were already paid for. Taken off your next payment.',
                                )}
                            </p>
                        )}
                    </div>
                    <div className="bg-card px-5 py-4">
                        <dt className="text-xs text-muted-foreground">
                            {t('Already paid')}
                        </dt>
                        <dd className="mt-1 text-2xl leading-tight font-bold tabular-nums">
                            {ledgerMoney(totals.paid)}{' '}
                            <span className="text-sm font-medium text-muted-foreground">
                                MAD
                            </span>
                        </dd>
                    </div>
                    <div className="bg-card px-5 py-4">
                        <dt className="text-xs text-muted-foreground">
                            {t('Salary')}
                        </dt>
                        <dd className="mt-1 text-2xl leading-tight font-bold tabular-nums">
                            {paysSalary && pay.salaryAmount !== null ? (
                                <>
                                    {ledgerMoney(Number(pay.salaryAmount))}{' '}
                                    <span className="text-sm font-medium text-muted-foreground">
                                        MAD ·{' '}
                                        {t(
                                            pay.salaryPeriod === 'weekly'
                                                ? 'per week'
                                                : 'per month',
                                        )}
                                    </span>
                                </>
                            ) : (
                                <span className="text-base font-medium text-muted-foreground">
                                    {t('No salary')}
                                </span>
                            )}
                        </dd>
                    </div>
                </dl>

                {paysCommission && businesses.length > 0 && (
                    <section className="space-y-3">
                        <h2 className="text-base font-semibold">
                            {t('By business')}
                        </h2>
                        <DataTableCard>
                            <DataTableCardTable>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>
                                                {t('Business')}
                                            </TableHead>
                                            <TableHead className="text-right">
                                                {t('Per delivered order')}
                                            </TableHead>
                                            <TableHead className="text-right">
                                                {t('Delivered orders')}
                                            </TableHead>
                                            <TableHead className="text-right">
                                                {t('Earned')}
                                            </TableHead>
                                            <TableHead className="text-right">
                                                {t('Owed to you')}
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {businesses.map((business) => (
                                            <TableRow key={business.id}>
                                                <TableCell className="font-semibold">
                                                    {business.name}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums">
                                                    {business.rate !== null
                                                        ? `${ledgerMoney(business.rate)} MAD`
                                                        : '—'}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums">
                                                    {business.orders}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums">
                                                    {ledgerMoney(
                                                        business.earned,
                                                    )}{' '}
                                                    MAD
                                                </TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                    {ledgerMoney(business.owed)}{' '}
                                                    MAD
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </DataTableCardTable>
                        </DataTableCard>
                    </section>
                )}

                <section className="space-y-3">
                    <h2 className="text-base font-semibold">{t('History')}</h2>
                    <LedgerTable entries={entries} />
                </section>
            </div>
        </ManagerLayout>
    );
}
