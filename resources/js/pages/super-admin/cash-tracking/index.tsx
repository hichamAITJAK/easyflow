import { Head } from '@inertiajs/react';
import { CashBoard } from '@/components/finance/cash-board';
import type {
    CashBusinessOption,
    CashFilters,
} from '@/components/finance/cash-board';
import type { CashRow } from '@/components/finance/cash-columns';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { cashTracking } from '@/routes/super-admin';

/**
 * The platform's cash tracking: every business's courier accounts, the
 * same figures and table as a business's own Cash tracking page.
 */
export default function SuperAdminCashTracking({
    filters,
    businesses,
    couriers,
}: {
    filters: CashFilters;
    businesses: CashBusinessOption[];
    couriers: CashRow[];
}) {
    const { t } = useTranslation();

    return (
        <SuperAdminLayout fullWidth>
            <Head title={t('Cash tracking')} />
            <CashBoard
                url={cashTracking().url}
                filters={filters}
                couriers={couriers}
                businesses={businesses}
                description={t(
                    'The cash-on-delivery money of every business, courier by courier.',
                )}
            />
        </SuperAdminLayout>
    );
}
