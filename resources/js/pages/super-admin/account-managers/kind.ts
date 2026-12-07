import * as accountRoutes from '@/routes/super-admin/account-managers';
import * as fulfilmentRoutes from '@/routes/super-admin/fulfilment-managers';

/**
 * The account manager screens also serve fulfilment managers: same form,
 * same pay, other wording and addresses.
 */
export type ManagerKind = 'account' | 'fulfilment';

export function managerRoutes(kind: ManagerKind) {
    return kind === 'fulfilment' ? fulfilmentRoutes : accountRoutes;
}

/** English keys, translated where shown. */
export const MANAGER_WORDS = {
    account: {
        many: 'Account managers',
        one: 'Account manager',
        add: 'Add account manager',
        create: 'Create account manager',
        back: 'Back to account managers',
        empty: 'No account manager yet',
        indexDescription:
            'Your staff who look after businesses. You pay them; the businesses do not see them in their team.',
        formDescription:
            'He works in the businesses you give him as their admin. You pay him; they do not see him in their team.',
        businessesPaid:
            'Give him his businesses and what he earns on each of their delivered orders. A business can have one account manager only.',
        businesses:
            'Give him his businesses. A business can have one account manager only.',
        allTaken: 'Every business already has an account manager.',
    },
    fulfilment: {
        many: 'Fulfilment managers',
        one: 'Fulfilment manager',
        add: 'Add fulfilment manager',
        create: 'Create fulfilment manager',
        back: 'Back to fulfilment managers',
        empty: 'No fulfilment manager yet',
        indexDescription:
            'Your staff who run the warehouse of businesses: scan, parcels, products and the fulfilment agents. You pay them.',
        formDescription:
            'He runs the warehouse of the businesses you give him and their fulfilment agents. You pay him; they do not see him in their team.',
        businessesPaid:
            'Give him his businesses and what he earns on each of their delivered orders. A business can have one fulfilment manager only.',
        businesses:
            'Give him his businesses. A business can have one fulfilment manager only.',
        allTaken: 'Every business already has a fulfilment manager.',
    },
} as const;
