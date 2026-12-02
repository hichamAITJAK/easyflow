import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useInitials } from '@/hooks/use-initials';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { UserRole } from '@/types';
import type { ChatPerson } from '@/types/message';

/** Role names as a conversation shows them. English keys, translated. */
export const CHAT_ROLE_LABELS: Partial<Record<UserRole, string>> = {
    super_admin: 'Super admin',
    admin: 'Admin',
    account_manager: 'Account manager',
    confirmation_agent: 'Confirmation',
    fulfilment_agent: 'Fulfilment',
    delivery_guy: 'Delivery',
};

/** The order people are grouped in when choosing who to write to. */
export const CHAT_ROLE_ORDER: UserRole[] = [
    'super_admin',
    'account_manager',
    'admin',
    'confirmation_agent',
    'fulfilment_agent',
    'delivery_guy',
];

/** The same role colours as the Team page, so a role reads the same everywhere. */
const ROLE_TINT: Partial<Record<UserRole, string>> = {
    // Platform staff read in ink, not in a team colour: the super admin
    // solid, the account manager light.
    super_admin: 'bg-foreground text-background',
    admin: 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300',
    account_manager: 'bg-foreground/10 text-foreground',
    confirmation_agent:
        'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
    fulfilment_agent:
        'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    delivery_guy:
        'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
};

const tint = (role: UserRole) =>
    ROLE_TINT[role] ?? 'bg-muted text-muted-foreground';

const AVATAR_SIZES = {
    xs: 'size-6 text-[10px]',
    sm: 'size-8 text-xs',
    md: 'size-10 text-sm',
} as const;

export function PersonAvatar({
    person,
    size = 'md',
    className,
}: {
    person: ChatPerson;
    size?: keyof typeof AVATAR_SIZES;
    className?: string;
}) {
    const initials = useInitials();

    return (
        <Avatar
            className={cn(
                'flex-none rounded-full',
                AVATAR_SIZES[size],
                className,
            )}
        >
            {person.avatar && (
                <AvatarImage
                    src={person.avatar}
                    alt=""
                    className="object-cover"
                />
            )}
            <AvatarFallback
                className={cn('rounded-full font-semibold', tint(person.role))}
            >
                {initials(person.name)}
            </AvatarFallback>
        </Avatar>
    );
}

/** Two people, overlapped: a conversation being read by its admin. */
export function PairAvatar({ people }: { people: ChatPerson[] }) {
    return (
        <span className="relative block size-10 flex-none">
            {people[0] && (
                <PersonAvatar
                    person={people[0]}
                    size="sm"
                    className="absolute top-0 left-0 size-[26px] text-[10px]"
                />
            )}
            {people[1] && (
                <PersonAvatar
                    person={people[1]}
                    size="sm"
                    className="absolute right-0 bottom-0 size-[26px] text-[10px] ring-2 ring-card"
                />
            )}
        </span>
    );
}

export function RoleTag({
    role,
    className,
}: {
    role: UserRole;
    className?: string;
}) {
    const { t } = useTranslation();

    return (
        <span
            className={cn(
                'inline-flex h-5 flex-none items-center rounded-full px-2 text-[11px] leading-none font-semibold whitespace-nowrap',
                tint(role),
                className,
            )}
        >
            {t(CHAT_ROLE_LABELS[role] ?? role)}
        </span>
    );
}

/**
 * "Delivery · Casablanca": what a person does, in a few words. Where
 * the list holds people of several businesses, "Admin · Atlas Shop".
 */
export function usePersonLine(): (person: ChatPerson) => string {
    const { t } = useTranslation();

    return (person) => {
        const role = t(CHAT_ROLE_LABELS[person.role] ?? person.role);

        const where = person.city ?? person.business;

        return where ? `${role} · ${where}` : role;
    };
}
