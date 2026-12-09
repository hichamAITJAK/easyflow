import { Head } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import CommissionEntryController, {
    index as commissionEntriesIndex,
    generateInvoicesFromFilters,
} from '@/actions/App/Http/Controllers/Commissions/CommissionEntryController';
import { CommissionsBoard } from '@/components/commissions/commissions-board';
import type { CommissionsEndpoints } from '@/components/commissions/commissions-board';
import { BUSINESS_INVOICE_ENDPOINTS } from '@/components/commissions/invoice-sheet';
import { useTranslation } from '@/hooks/use-translation';
import { dashboard } from '@/routes';

const ENDPOINTS: CommissionsEndpoints = {
    index: commissionEntriesIndex().url,
    generateInvoice: CommissionEntryController.generateInvoice.form(),
    generateFromFilters: (query) => generateInvoicesFromFilters({ query }).url,
    invoice: BUSINESS_INVOICE_ENDPOINTS,
};

/** A business's commissions: its agents' entries and invoices. */
export default function CommissionEntriesIndex(
    props: Omit<ComponentProps<typeof CommissionsBoard>, 'endpoints'>,
) {
    const { t } = useTranslation();

    return (
        <>
            <Head title={t('Commissions')} />
            <CommissionsBoard
                {...props}
                endpoints={ENDPOINTS}
                className="p-4"
            />
        </>
    );
}

CommissionEntriesIndex.layout = {
    breadcrumbs: [
        {
            title: 'Dashboard',
            href: dashboard(),
        },
        {
            title: 'Commissions',
            href: '/commission-entries',
        },
    ],
};
