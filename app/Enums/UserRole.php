<?php

namespace App\Enums;

enum UserRole: string
{
    case SUPER_ADMIN = 'super_admin';
    case ADMIN = 'admin';
    case CONFIRMATION_AGENT = 'confirmation_agent';
    case FULFILMENT_AGENT = 'fulfilment_agent';

    /** Produces ad creatives for the Creatives module; no orders, no warehouse. */
    case CREATIVES_EDITOR = 'creatives_editor';

    /**
     * Platform staff looking after several businesses. Created by the
     * super admin and paid by the platform; belongs to no business, and
     * works as the admin of whichever of his businesses he has open.
     */
    case ACCOUNT_MANAGER = 'account_manager';

    /**
     * Platform staff running the warehouse side of several businesses:
     * scan, parcels, products and the fulfilment agents. Created by the
     * super admin and paid by the platform like an account manager; works
     * in whichever of his businesses he has open, as a fulfilment lead,
     * never as its admin.
     */
    case FULFILMENT_MANAGER = 'fulfilment_manager';

    /**
     * Whether this role runs a business: its admin, or platform staff
     * (account manager, super admin) working in it. Every "admins only"
     * rule reads this, so they can never drift apart.
     */
    public function runsBusiness(): bool
    {
        return in_array($this, [self::ADMIN, self::ACCOUNT_MANAGER, self::SUPER_ADMIN], true);
    }

    /**
     * Platform staff: they belong to no business and work in the one they
     * have open (users.active_business_id).
     */
    public function isStaff(): bool
    {
        return in_array($this, [self::SUPER_ADMIN, self::ACCOUNT_MANAGER, self::FULFILMENT_MANAGER], true);
    }

    /**
     * Staff given a set of businesses by the super admin, each with a
     * commission per delivered order: account and fulfilment managers.
     */
    public function holdsBusinesses(): bool
    {
        return in_array($this, [self::ACCOUNT_MANAGER, self::FULFILMENT_MANAGER], true);
    }

    /**
     * The businesses column naming who holds a business in this role, and
     * the one with what he earns per delivered order there.
     *
     * @return array{0: string, 1: string}|null
     */
    public function portfolioColumns(): ?array
    {
        return match ($this) {
            self::ACCOUNT_MANAGER => ['account_manager_id', 'account_manager_commission'],
            self::FULFILMENT_MANAGER => ['fulfilment_manager_id', 'fulfilment_manager_commission'],
            default => null,
        };
    }

    /**
     * Platform people: they belong to no business. Platform staff, plus
     * creatives editors, who work for the super admin and never inside a
     * business.
     */
    public function isPlatform(): bool
    {
        return $this->isStaff() || $this === self::CREATIVES_EDITOR;
    }
}
