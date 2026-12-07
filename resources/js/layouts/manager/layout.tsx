import { Link, usePage } from '@inertiajs/react';
import {
    Briefcase,
    Building2,
    LayoutDashboard,
    MessagesSquare,
    PackageSearch,
    Wallet,
    Warehouse,
} from 'lucide-react';
import type { PropsWithChildren } from 'react';
import AppLogoIcon from '@/components/app-logo-icon';
import { AppShell } from '@/components/app-shell';
import { AppearanceDropdown } from '@/components/appearance-dropdown';
import { LanguageDropdown } from '@/components/language-dropdown';
import { BusinessSwitcher } from '@/components/manager/business-switcher';
import { NavMain } from '@/components/nav-main';
import { NavUser } from '@/components/nav-user';
import { Badge } from '@/components/ui/badge';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarInset,
    SidebarTrigger,
} from '@/components/ui/sidebar';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import {
    commissions as fulfilmentCommissions,
    dashboard as fulfilmentDashboard,
} from '@/routes/fulfilment-manager';
import { index as fulfilmentResearch } from '@/routes/fulfilment-manager/research';
import { commissions, dashboard, home, messages } from '@/routes/manager';
import type { NavItem, PageProps } from '@/types';

const navItems: NavItem[] = [
    {
        title: 'My businesses',
        href: home(),
        icon: Building2,
    },
    {
        title: 'Dashboard',
        href: dashboard(),
        icon: LayoutDashboard,
    },
    {
        title: 'Messages',
        href: messages(),
        icon: MessagesSquare,
        badge: 'messages-all',
    },
    {
        title: 'My commissions',
        href: commissions(),
        icon: Wallet,
    },
];

/** The fulfilment manager's own space: no messages, no business pages. */
const fulfilmentNavItems: NavItem[] = [
    {
        title: 'Dashboard',
        href: fulfilmentDashboard(),
        icon: LayoutDashboard,
    },
    {
        title: 'Product research',
        href: fulfilmentResearch(),
        icon: PackageSearch,
        badge: 'research',
    },
    {
        title: 'My commissions',
        href: fulfilmentCommissions(),
        icon: Wallet,
    },
];

/**
 * The account manager's own shell: his businesses, the dashboard across
 * them and his pay. Shaped like the super admin's, since it is the same
 * kind of view from above, but with none of the platform's own screens.
 * Opening a business leaves this shell for that business's workspace.
 */
export default function ManagerLayout({
    children,
    fullWidth = false,
    flush = false,
}: PropsWithChildren<{
    /** Dashboards span the whole screen; lists and forms stay readable at 6xl. */
    fullWidth?: boolean;
    /** No padding at all: Messages fills the screen and spaces itself. */
    flush?: boolean;
}>) {
    const { t } = useTranslation();
    const { auth } = usePage<PageProps>().props;
    // A fulfilment manager wears the same shell, with his own links.
    const fulfilment = auth.user?.role === 'fulfilment_manager';
    const items = fulfilment ? fulfilmentNavItems : navItems;
    const homeHref = fulfilment ? fulfilmentDashboard() : home();

    return (
        <AppShell variant="sidebar" className="font-sora text-sm font-medium">
            <Sidebar
                collapsible="icon"
                className="border-r border-border [&_[data-sidebar=sidebar]]:bg-background"
            >
                <SidebarHeader className="flex h-16 shrink-0 items-center justify-center p-0">
                    <Link
                        href={homeHref}
                        prefetch
                        className="flex items-center justify-center rounded-lg"
                    >
                        <AppLogoIcon className="size-12 shrink-0 rounded-lg group-data-[collapsible=icon]:size-9 motion-safe:animate-logo-spin" />
                    </Link>
                </SidebarHeader>

                <SidebarContent className="pb-4">
                    <NavMain items={items} />
                </SidebarContent>

                <SidebarFooter className="border-t border-border p-2.5">
                    <NavUser />
                </SidebarFooter>
            </Sidebar>

            <SidebarInset className="overflow-x-hidden">
                <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
                    <SidebarTrigger className="size-7" />

                    <Badge
                        variant="outline"
                        className="hidden gap-1.5 border-primary/30 bg-primary/10 font-medium text-primary sm:inline-flex"
                    >
                        {fulfilment ? (
                            <Warehouse className="size-3" />
                        ) : (
                            <Briefcase className="size-3" />
                        )}
                        {fulfilment
                            ? t('Fulfilment manager')
                            : t('Account manager')}
                    </Badge>

                    <div className="ml-auto flex items-center gap-1">
                        <BusinessSwitcher />
                        <LanguageDropdown />
                        <AppearanceDropdown />
                    </div>
                </header>

                <main
                    className={cn(
                        'mx-auto w-full flex-1',
                        !flush && 'px-4 py-8 md:px-6',
                        !fullWidth && !flush && 'max-w-6xl',
                    )}
                >
                    {children}
                </main>
            </SidebarInset>
        </AppShell>
    );
}
