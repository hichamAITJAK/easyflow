import type { InertiaLinkProps } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';

export type BreadcrumbItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
};

/** 'Main' sits at the top with no heading (Dashboard). */
export type NavGroup =
    'Main' | 'Sales' | 'Catalog' | 'Team' | 'Finance' | 'Setup';

export type NavItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
    icon?: LucideIcon | null;
    isActive?: boolean;
    /** Sidebar section the link sits under; defaults to Main. */
    group?: NavGroup;
    /**
     * A live count beside the link: messages waiting to be read, in the
     * business one is working in or, with 'messages-all', in all of them
     * (the account manager's own menu, the super admin's).
     */
    badge?: 'messages' | 'messages-all' | 'research';
};
