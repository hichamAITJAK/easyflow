import type { InertiaLinkProps } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';

export type BreadcrumbItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
};

export type NavGroup = 'Platform' | 'Team' | 'Finance' | 'Setup';

export type NavItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
    icon?: LucideIcon | null;
    isActive?: boolean;
    /** Sidebar section the link sits under; defaults to Platform. */
    group?: NavGroup;
    /** A live count beside the link: messages waiting to be read. */
    badge?: 'messages';
};
