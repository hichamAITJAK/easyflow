import { Head } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import { CommissionsBoard } from '@/components/commissions/commissions-board';
import type { CommissionsEndpoints } from '@/components/commissions/commissions-board';
import { useTranslation } from '@/hooks/use-translation';
import { dashboard } from '@/routes';
import { index } from '@/routes/creatives/commissions';
import { download, show } from '@/routes/creatives/commissions/invoices';

/** An editor reads his own lines and invoices; he never invoices or pays. */
const ENDPOINTS: CommissionsEndpoints = {
    index: index().url,
    invoice: {
        show: (id) => show(id).url,
        download: (id) => download(id).url,
    },
};

/** A creatives editor's pay: what the platform owes him and has paid. */
export default function CreativesCommissions(
    props: Omit<ComponentProps<typeof CommissionsBoard>, 'endpoints'>,
) {
    const { t } = useTranslation();

    return (
        <>
            <Head title={t('Commissions')} />
            <CommissionsBoard
                {...props}
                endpoints={ENDPOINTS}
                people="editors"
                className="p-4"
            />
        </>
    );
}

CreativesCommissions.layout = {
    breadcrumbs: [
        { title: 'Dashboard', href: dashboard() },
        { title: 'Commissions', href: '/creatives/commissions' },
    ],
};
