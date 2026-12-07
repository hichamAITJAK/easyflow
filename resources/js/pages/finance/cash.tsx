import { Head } from '@inertiajs/react';
import { CashBoard } from '@/components/finance/cash-board';
import type { CashFilters } from '@/components/finance/cash-board';
import type { CashRow } from '@/components/finance/cash-columns';
import { useTranslation } from '@/hooks/use-translation';
import { dashboard } from '@/routes';
import { index as cashIndex } from '@/routes/finance/cash';

export default function CashTracking({
    filters,
    couriers,
}: {
    filters: CashFilters;
    couriers: CashRow[];
}) {
    const { t } = useTranslation();

    return (
        <>
            <Head title={t('Cash tracking')} />

            <div className="p-4">
                <CashBoard
                    url={cashIndex().url}
                    filters={filters}
                    couriers={couriers}
                    description={t(
                        'Where your cash-on-delivery money is: with your couriers.',
                    )}
                />
            </div>
        </>
    );
}

CashTracking.layout = {
    breadcrumbs: [
        { title: 'Dashboard', href: dashboard() },
        { title: 'Cash tracking', href: cashIndex() },
    ],
};
