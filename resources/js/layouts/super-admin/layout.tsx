import { Link } from '@inertiajs/react';
import {
    Banknote,
    Briefcase,
    Building2,
    Calculator,
    Clapperboard,
    LayoutDashboard,
    Palette,
    MessagesSquare,
    PackageSearch,
    ShieldCheck,
    Store,
    Truck,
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
    cashTracking,
    dashboard,
    messages,
    profitCalculator,
} from '@/routes/super-admin';
import { index as accountManagersIndex } from '@/routes/super-admin/account-managers';
import { index as businessesIndex } from '@/routes/super-admin/businesses';
import { index as couriersIndex } from '@/routes/super-admin/couriers';
import { index as creativeCommissionsIndex } from '@/routes/super-admin/creative-commissions';
import { index as creativeEditorsIndex } from '@/routes/super-admin/creative-editors';
import { index as creativesIndex } from '@/routes/super-admin/creatives';
import { index as fulfilmentManagersIndex } from '@/routes/super-admin/fulfilment-managers';
import { index as platformsIndex } from '@/routes/super-admin/platforms';
import { index as researchIndex } from '@/routes/super-admin/research';
import type { NavItem } from '@/types';

const navItems: NavItem[] = [
    {
        title: 'Dashboard',
        href: dashboard(),
        icon: LayoutDashboard,
    },
    {
        title: 'Businesses',
        group: 'Sales',
        href: businessesIndex(),
        icon: Building2,
    },
    {
        title: 'Creatives',
        group: 'Catalog',
        href: creativesIndex(),
        icon: Clapperboard,
    },
    {
        title: 'Product research',
        group: 'Catalog',
        href: researchIndex(),
        icon: PackageSearch,
        badge: 'research',
    },
    {
        title: 'Messages',
        group: 'Team',
        href: messages(),
        icon: MessagesSquare,
        badge: 'messages-all',
    },
    {
        title: 'Account managers',
        group: 'Team',
        href: accountManagersIndex(),
        icon: Briefcase,
    },
    {
        title: 'Fulfilment managers',
        group: 'Team',
        href: fulfilmentManagersIndex(),
        icon: Warehouse,
    },
    {
        title: 'Creative editors',
        group: 'Team',
        href: creativeEditorsIndex(),
        icon: Palette,
    },
    {
        title: 'Commissions',
        group: 'Team',
        href: creativeCommissionsIndex(),
        icon: Wallet,
    },
    {
        title: 'Cash tracking',
        group: 'Finance',
        href: cashTracking(),
        icon: Banknote,
    },
    {
        title: 'Profit calculator',
        group: 'Finance',
        href: profitCalculator(),
        icon: Calculator,
    },
    {
        title: 'Platforms',
        group: 'Setup',
        href: platformsIndex(),
        icon: Store,
    },
    {
        title: 'Delivery couriers',
        group: 'Setup',
        href: couriersIndex(),
        icon: Truck,
    },
];

function SuperAdminSidebar() {
    return (
        <Sidebar
            collapsible="icon"
            className="border-r border-border [&_[data-sidebar=sidebar]]:bg-background"
        >
            <SidebarHeader className="flex h-16 shrink-0 items-center justify-center p-0">
                <Link
                    href={dashboard()}
                    prefetch
                    className="flex items-center justify-center rounded-lg"
                >
                    <AppLogoIcon className="size-12 shrink-0 rounded-lg group-data-[collapsible=icon]:size-9 motion-safe:animate-logo-spin" />
                </Link>
            </SidebarHeader>

            <SidebarContent className="pb-4">
                <NavMain items={navItems} />
            </SidebarContent>

            <SidebarFooter className="border-t border-border p-2.5">
                <NavUser />
            </SidebarFooter>
        </Sidebar>
    );
}

/**
 * Dedicated shell for the platform-level super admin surface — deliberately
 * not the tenant AppSidebar, so it never visually reads as part of a
 * business's workspace: no tenant nav items, and the header carries a
 * "Platform" marker instead of a workspace identity.
 */
export default function SuperAdminLayout({
    children,
    fullWidth = false,
    flush = false,
}: PropsWithChildren<{
    /** Dashboards span the whole screen; forms and tables stay readable at 6xl. */
    fullWidth?: boolean;
    /** No padding at all: Messages fills the screen and spaces itself. */
    flush?: boolean;
}>) {
    const { t } = useTranslation();

    return (
        // Super admin reads in Sora, 14px medium, unlike the tenant app.
        <AppShell variant="sidebar" className="font-sora text-sm font-medium">
            <SuperAdminSidebar />
            <SidebarInset className="overflow-x-hidden">
                <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
                    <SidebarTrigger className="size-7" />

                    <Badge
                        variant="outline"
                        className="gap-1.5 border-amber-500/30 bg-amber-500/10 font-medium text-amber-600 dark:text-amber-400"
                    >
                        <ShieldCheck className="size-3" />
                        {t('Super Admin')}
                    </Badge>

                    {/* Opening a business sends him into it as its admin. */}
                    <BusinessSwitcher />

                    <div className="ml-auto flex items-center gap-1">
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
