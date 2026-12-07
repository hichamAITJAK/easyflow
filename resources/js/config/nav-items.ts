import {
    Banknote,
    Clapperboard,
    LayoutGrid,
    MessageCircleHeart,
    MessagesSquare,
    Package,
    PackageSearch,
    ScaleIcon,
    ScanLine,
    ShoppingCart,
    Store,
    Truck,
    Users,
    UsersRound,
    Wallet,
} from 'lucide-react';
import { dashboard } from '@/routes';
import { index as commissionEntriesIndex } from '@/routes/commission-entries';
import { index as creativesIndex } from '@/routes/creatives';
import { index as editorCommissionsIndex } from '@/routes/creatives/commissions';
import { index as customersIndex } from '@/routes/customers';
import { index as deliveryCouriersIndex } from '@/routes/delivery-couriers';
import { index as cashTrackingIndex } from '@/routes/finance/cash';
import { index as fulfillmentIndex } from '@/routes/fulfillment';
import { index as messagesIndex } from '@/routes/messages';
import { index as ordersIndex } from '@/routes/orders';
import { index as parcelsIndex } from '@/routes/parcels';
import { index as productsIndex } from '@/routes/products';
import { index as reviewsIndex } from '@/routes/reviews';
import { index as settlementsIndex } from '@/routes/settlements';
import { index as storesIndex } from '@/routes/stores';
import { index as usersIndex } from '@/routes/users';
import type { NavItem, UserRole } from '@/types';

export const mainNavItems: NavItem[] = [
    {
        title: 'Dashboard',
        href: dashboard(),
        icon: LayoutGrid,
    },
    {
        title: 'Orders',
        group: 'Sales',
        href: ordersIndex(),
        icon: ShoppingCart,
    },
    {
        title: 'Parcels',
        group: 'Sales',
        href: parcelsIndex(),
        icon: PackageSearch,
    },
    {
        title: 'Customers',
        group: 'Sales',
        href: customersIndex(),
        icon: UsersRound,
    },
    {
        title: 'Reviews',
        group: 'Sales',
        href: reviewsIndex(),
        icon: MessageCircleHeart,
    },
    {
        title: 'Products',
        group: 'Catalog',
        href: productsIndex(),
        icon: Package,
    },
    // Blacklist is hidden from every sidebar for now, not removed: the
    // page still works at /customers/blacklist. Restore this entry (and
    // the ShieldBan + customersBlacklist imports) to bring the link back.
    // {
    //     title: 'Blacklist',
    //     href: customersBlacklist(),
    //     icon: ShieldBan,
    // },
    {
        title: 'Messages',
        group: 'Team',
        href: messagesIndex(),
        icon: MessagesSquare,
        badge: 'messages',
    },
    {
        title: 'Members',
        group: 'Team',
        href: usersIndex(),
        icon: Users,
    },
    {
        title: 'Commissions',
        group: 'Team',
        href: commissionEntriesIndex(),
        icon: Wallet,
    },
    {
        title: 'Cash tracking',
        group: 'Finance',
        href: cashTrackingIndex(),
        icon: Banknote,
    },
    {
        title: 'Settlements',
        group: 'Finance',
        href: settlementsIndex(),
        icon: ScaleIcon,
    },
    {
        title: 'Stores',
        group: 'Setup',
        href: storesIndex(),
        icon: Store,
    },
    {
        title: 'Delivery couriers',
        group: 'Setup',
        href: deliveryCouriersIndex(),
        icon: Truck,
    },
    // Reports is hidden from the nav for now, not removed: the route and
    // page still work at /reports. Restore this entry (and the two
    // imports) to bring the link back.
    // {
    //     title: 'Reports',
    //     href: reportsIndex(),
    //     icon: BarChart3,
    // },
];

// Nav items not listed here are visible to every authenticated role.
//
// A fulfilment agent is left out of every entry: their sidebar is built
// from FULFILMENT_NAV_ITEMS below instead, because the sidebar items they
// would otherwise inherit (Orders, Parcels, Products, Customers) either
// 403 or — worse — render permanently empty, since order visibility for
// that role scopes to assignments they are never given.
export const navItemRoles: Partial<Record<string, UserRole[]>> = {
    Dashboard: [
        'super_admin',
        'admin',
        'account_manager',
        'confirmation_agent',
    ],
    Orders: ['super_admin', 'admin', 'account_manager', 'confirmation_agent'],
    Parcels: ['super_admin', 'admin', 'account_manager', 'confirmation_agent'],
    Products: ['super_admin', 'admin', 'account_manager', 'confirmation_agent'],
    Customers: [
        'super_admin',
        'admin',
        'account_manager',
        'confirmation_agent',
    ],
    // The people who talk to customers, and the platform staff working
    // in the business. Not the business's own admin.
    Reviews: ['super_admin', 'account_manager', 'confirmation_agent'],
    Commissions: [
        'super_admin',
        'admin',
        'account_manager',
        'confirmation_agent',
    ],
    // Not the business admin: he has no messages. The fulfilment list
    // below carries its own entry.
    Messages: ['super_admin', 'account_manager', 'confirmation_agent'],
    Members: ['super_admin', 'admin', 'account_manager'],
    Stores: ['super_admin', 'admin', 'account_manager'],
    'Delivery couriers': ['super_admin', 'admin', 'account_manager'],
    'Cash tracking': ['super_admin', 'admin', 'account_manager'],
    Settlements: ['super_admin', 'admin', 'account_manager'],
    Reports: ['super_admin', 'admin', 'account_manager'],
};

/**
 * The fulfilment agent's sidebar: the scan workspace they work from, and
 * their own commission entries. Kept as its own list rather than a filter
 * over mainNavItems because only one of its destinations appears there at
 * all — the workspace is not part of the ordinary operations nav.
 */
const FULFILMENT_NAV_ITEMS: NavItem[] = [
    {
        title: 'Fulfilment',
        href: fulfillmentIndex(),
        icon: ScanLine,
    },
    {
        title: 'Parcels',
        href: parcelsIndex(),
        icon: PackageSearch,
    },
    {
        title: 'Products',
        href: productsIndex(),
        icon: Package,
    },
    {
        title: 'Messages',
        href: messagesIndex(),
        icon: MessagesSquare,
        badge: 'messages',
    },
    {
        title: 'Commissions',
        href: commissionEntriesIndex(),
        icon: Wallet,
    },
];

/**
 * A fulfilment manager inside one of his businesses: the warehouse
 * screens his agents use, plus the fulfilment agents themselves. His
 * dashboard and pay are in his own space (the switcher's way back).
 */
const FULFILMENT_MANAGER_NAV_ITEMS: NavItem[] = [
    {
        title: 'Fulfilment',
        href: fulfillmentIndex(),
        icon: ScanLine,
    },
    {
        title: 'Parcels',
        href: parcelsIndex(),
        icon: PackageSearch,
    },
    {
        title: 'Products',
        href: productsIndex(),
        icon: Package,
    },
    {
        title: 'Fulfilment agents',
        href: usersIndex(),
        icon: Users,
    },
];

/**
 * A creatives editor lives in the Creatives module alone, plus his own
 * pay: commissions and invoices from the platform, never a business's.
 */
const CREATIVES_EDITOR_NAV_ITEMS: NavItem[] = [
    {
        title: 'Creatives',
        href: creativesIndex(),
        icon: Clapperboard,
    },
    {
        title: 'Commissions',
        href: editorCommissionsIndex(),
        icon: Wallet,
    },
];

export function getVisibleNavItems(role?: UserRole | null): NavItem[] {
    if (role === 'fulfilment_agent') {
        return FULFILMENT_NAV_ITEMS;
    }

    if (role === 'creatives_editor') {
        return CREATIVES_EDITOR_NAV_ITEMS;
    }

    if (role === 'fulfilment_manager') {
        return FULFILMENT_MANAGER_NAV_ITEMS;
    }

    return mainNavItems.filter((item) => {
        const allowedRoles = navItemRoles[item.title];

        return !allowedRoles || (role && allowedRoles.includes(role));
    });
}
