import { Head } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import { CommissionsBoard } from '@/components/commissions/commissions-board';
import type { CommissionsEndpoints } from '@/components/commissions/commissions-board';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { index } from '@/routes/super-admin/creative-commissions';
import {
    download,
    fromFilters,
    paid,
    show,
    store,
} from '@/routes/super-admin/creative-commissions/invoices';

const ENDPOINTS: CommissionsEndpoints = {
    index: index().url,
    generateInvoice: store.form(),
    generateFromFilters: (query) => fromFilters({ query }).url,
    invoice: {
        show: (id) => show(id).url,
        paid: (id) => paid(id).url,
        download: (id) => download(id).url,
    },
};

/**
 * What the platform owes its creatives editors: the same commissions and
 * invoices screen a business has for its agents.
 */
export default function SuperAdminCreativeCommissions(
    props: Omit<ComponentProps<typeof CommissionsBoard>, 'endpoints'>,
) {
    const { t } = useTranslation();

    return (
        <SuperAdminLayout fullWidth>
            <Head title={t('Creative commissions')} />
            <CommissionsBoard
                {...props}
                endpoints={ENDPOINTS}
                people="editors"
            />
        </SuperAdminLayout>
    );
}
