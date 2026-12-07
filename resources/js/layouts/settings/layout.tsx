import { Link, usePage } from '@inertiajs/react';
import type { PropsWithChildren } from 'react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useCurrentUrl } from '@/hooks/use-current-url';
import { useTranslation } from '@/hooks/use-translation';
import AppLayout from '@/layouts/app-layout';
import ManagerLayout from '@/layouts/manager/layout';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { cn, toUrl } from '@/lib/utils';
import { edit as editAppearance } from '@/routes/appearance';
import { edit as editBusiness } from '@/routes/business';
import { edit } from '@/routes/profile';
import { edit as editSecurity } from '@/routes/security';
import { index as sessionsIndex } from '@/routes/sessions';
import type { NavItem, PageProps } from '@/types';

const sidebarNavItems: NavItem[] = [
    {
        title: 'Profile',
        href: edit(),
        icon: null,
    },
    {
        title: 'Security',
        href: editSecurity(),
        icon: null,
    },
    {
        title: 'Sessions',
        href: sessionsIndex(),
        icon: null,
    },
    {
        title: 'Appearance',
        href: editAppearance(),
        icon: null,
    },
];

// Admin-only: business-wide settings are gated by `can:manage-users`, so
// showing this to an agent would be a link into a 403.
const businessNavItem: NavItem = {
    title: 'Business',
    href: editBusiness(),
    icon: null,
};

export default function SettingsLayout({ children }: PropsWithChildren) {
    const { t } = useTranslation();

    const { isCurrentOrParentUrl } = useCurrentUrl();
    const { auth } = usePage<PageProps>().props;

    const isSuperAdmin = auth.user?.role === 'super_admin';

    // Settings is shared by both surfaces, so the shell follows the user
    // rather than the route: a super admin keeps the platform sidebar
    // instead of being dropped into a tenant workspace they don't belong to.
    // An account manager's settings are his own, not a business's: they
    // open in his shell whether or not he has a business open.
    const isManager =
        auth.user?.role === 'account_manager' ||
        auth.user?.role === 'fulfilment_manager';
    const ownShell = isSuperAdmin || isManager;
    const Shell = isSuperAdmin
        ? SuperAdminLayout
        : isManager
          ? ManagerLayout
          : AppLayout;

    const isAdmin =
        auth.user?.role === 'admin' || auth.user?.role === 'super_admin';

    const navItems = isSuperAdmin
        ? sidebarNavItems
        : [...sidebarNavItems, ...(isAdmin ? [businessNavItem] : [])];

    return (
        <Shell>
            {/* SuperAdminLayout already pads its <main>; AppLayout does not. */}
            <div className={cn(!ownShell && 'px-4 py-6')}>
                <Heading
                    title={t('Settings')}
                    description={t('Manage your profile and account settings')}
                />

                <div className="flex flex-col lg:flex-row lg:space-x-12">
                    <aside className="w-full max-w-xl lg:w-48">
                        <nav
                            className="flex flex-col space-y-1 space-x-0"
                            aria-label={t('Settings')}
                        >
                            {navItems.map((item, index) => (
                                <Button
                                    key={`${toUrl(item.href)}-${index}`}
                                    size="sm"
                                    variant="ghost"
                                    asChild
                                    className={cn('w-full justify-start', {
                                        'bg-muted': isCurrentOrParentUrl(
                                            item.href,
                                        ),
                                    })}
                                >
                                    <Link href={item.href}>
                                        {item.icon && (
                                            <item.icon className="h-4 w-4" />
                                        )}
                                        {t(item.title)}
                                    </Link>
                                </Button>
                            ))}
                        </nav>
                    </aside>

                    <Separator className="my-6 lg:hidden" />

                    <div className="flex-1">
                        <section className="mx-auto max-w-5xl space-y-12">
                            {children}
                        </section>
                    </div>
                </div>
            </div>
        </Shell>
    );
}
