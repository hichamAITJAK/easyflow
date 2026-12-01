<?php

namespace App\Enums;

enum UserRole: string
{
    case SUPER_ADMIN = 'super_admin';
    case ADMIN = 'admin';
    case CONFIRMATION_AGENT = 'confirmation_agent';
    case FULFILMENT_AGENT = 'fulfilment_agent';

    /** Delivers the business's own parcels in one city, instead of a courier company. */
    case DELIVERY_GUY = 'delivery_guy';

    /** Produces ad creatives for the Creatives module; no orders, no warehouse. */
    case CREATIVES_EDITOR = 'creatives_editor';

    /**
     * Platform staff looking after several businesses. Created by the
     * super admin and paid by the platform; belongs to no business, and
     * works as the admin of whichever of his businesses he has open.
     */
    case ACCOUNT_MANAGER = 'account_manager';

    /**
     * Whether this role runs a business: its admin, or an account
     * manager working in it. Every "admins only" rule reads this, so
     * the two can never drift apart.
     */
    public function runsBusiness(): bool
    {
        return in_array($this, [self::ADMIN, self::ACCOUNT_MANAGER], true);
    }
}
