import { router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    Building2,
    Check,
    ChevronsUpDown,
    LayoutGrid,
    MessagesSquare,
} from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from '@/components/ui/command';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import { dashboard as fulfilmentDashboard } from '@/routes/fulfilment-manager';
import { open as fulfilmentOpenBusiness } from '@/routes/fulfilment-manager/businesses';
import {
    dashboard as managerDashboard,
    messages as managerMessages,
} from '@/routes/manager';
import { open as managerOpenBusiness } from '@/routes/manager/businesses';
import { messages as platformMessages } from '@/routes/super-admin';
import {
    index as platformBusinesses,
    open as platformOpenBusiness,
} from '@/routes/super-admin/businesses';
import type { PageProps } from '@/types';

/** Past this many businesses the list gets a search field. */
const SEARCH_FROM = 6;

/**
 * Platform staff's way between businesses, on every screen: an account
 * manager's own businesses, or every business for the super admin.
 *
 * It names the business he is working in, in the header where he cannot
 * miss it: every tenant screen looks the same from one business to the
 * next, and acting in the wrong one is the mistake this guards against.
 * Renders nothing for anyone else.
 */
export function BusinessSwitcher() {
    const { t } = useTranslation();
    const { auth, messagesUnreadAll } = usePage<PageProps>().props;
    const [open, setOpen] = useState(false);
    const [switching, setSwitching] = useState<number | null>(null);

    const businesses = auth.managedBusinesses;

    if (!businesses) {
        return null;
    }

    const isPlatform = auth.user.role === 'super_admin';
    // A fulfilment manager has no messages, and his own addresses.
    const isFulfilment = auth.user.role === 'fulfilment_manager';
    const openBusiness = isPlatform
        ? platformOpenBusiness
        : isFulfilment
          ? fulfilmentOpenBusiness
          : managerOpenBusiness;
    const messages = isPlatform ? platformMessages : managerMessages;
    // The super admin's way back to the platform panel; a manager's to the
    // dashboard across his businesses.
    const allBusinesses = isPlatform
        ? platformBusinesses
        : isFulfilment
          ? fulfilmentDashboard
          : managerDashboard;

    const current = businesses.find((business) => business.open) ?? null;
    const target =
        switching === null
            ? null
            : (businesses.find((business) => business.id === switching) ??
              null);
    // Everything waiting for him, wherever it is: his businesses and the
    // super admin.
    const waiting =
        typeof messagesUnreadAll === 'number' ? messagesUnreadAll : 0;
    // Someone outside the business he has open wrote to him: say so on
    // the way there.
    const elsewhere = waiting > (current?.unread ?? 0);

    const switchTo = (id: number) => {
        setOpen(false);

        if (id === current?.id || switching !== null) {
            return;
        }

        setSwitching(id);
        router.post(
            openBusiness(id).url,
            {},
            { onFinish: () => setSwitching(null) },
        );
    };

    const go = (url: string) => {
        setOpen(false);
        router.visit(url);
    };

    // While a business opens, the trigger already names it.
    const shown = target ?? current;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    role="combobox"
                    aria-expanded={open}
                    aria-busy={switching !== null}
                    aria-label={
                        current
                            ? t('Working in :business. Switch business', {
                                  business: current.name,
                              })
                            : t('Choose a business')
                    }
                    disabled={switching !== null}
                    className={cn(
                        'group/switcher relative flex h-8 max-w-[48vw] min-w-0 items-center gap-2 rounded-full border pr-2.5 pl-1 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-progress sm:max-w-[260px]',
                        shown
                            ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                            : 'border-dashed border-border bg-card pl-2.5 text-muted-foreground hover:border-solid hover:text-foreground',
                    )}
                >
                    {shown ? (
                        <BusinessMark
                            name={shown.name}
                            logo={shown.logo}
                            size="sm"
                        />
                    ) : (
                        <Building2 className="size-4 flex-none" aria-hidden />
                    )}
                    <span className="truncate">
                        {target
                            ? t('Opening :business…', { business: target.name })
                            : current
                              ? current.name
                              : t('Choose a business')}
                    </span>
                    {switching !== null ? (
                        <Spinner className="size-3.5 flex-none" />
                    ) : (
                        <ChevronsUpDown
                            className="size-3.5 flex-none opacity-60 transition-opacity group-hover/switcher:opacity-100"
                            aria-hidden
                        />
                    )}
                    {elsewhere && switching === null && (
                        <span
                            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#F2602F] ring-2 ring-background"
                            title={t('Unread messages elsewhere')}
                        />
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 overflow-hidden p-0">
                <SwitcherHeading
                    current={current}
                    isPlatform={isPlatform}
                    count={businesses.length}
                />
                <Command>
                    {businesses.length > SEARCH_FROM && (
                        <CommandInput placeholder={t('Search a business')} />
                    )}
                    <CommandList className="max-h-none overflow-visible">
                        <CommandEmpty>{t('No business found.')}</CommandEmpty>
                        {/* Only the businesses scroll; the shortcuts stay put. */}
                        <div className="max-h-[min(320px,50vh)] overflow-y-auto overscroll-contain">
                            <CommandGroup
                                heading={
                                    isPlatform
                                        ? t('Businesses')
                                        : t('My businesses')
                                }
                            >
                                {businesses.map((business) => {
                                    const unread = business.unread ?? 0;

                                    return (
                                        <CommandItem
                                            key={business.id}
                                            value={`${business.name} ${business.id}`}
                                            aria-current={
                                                business.open
                                                    ? 'true'
                                                    : undefined
                                            }
                                            className={cn(
                                                'gap-3 py-2',
                                                business.open && 'bg-primary/5',
                                            )}
                                            onSelect={() =>
                                                switchTo(business.id)
                                            }
                                        >
                                            <BusinessMark
                                                name={business.name}
                                                logo={business.logo}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-medium">
                                                    {business.name}
                                                </span>
                                                {(business.open ||
                                                    unread > 0) && (
                                                    <span
                                                        className={cn(
                                                            'block truncate text-xs',
                                                            business.open
                                                                ? 'text-primary'
                                                                : 'text-muted-foreground',
                                                        )}
                                                    >
                                                        {business.open
                                                            ? t('Open now')
                                                            : t(
                                                                  ':count unread messages',
                                                                  {
                                                                      count: unread,
                                                                  },
                                                              )}
                                                    </span>
                                                )}
                                            </span>
                                            {unread > 0 && (
                                                <CountBadge count={unread} />
                                            )}
                                            {business.open && (
                                                <Check
                                                    className="size-4 text-primary"
                                                    aria-hidden
                                                />
                                            )}
                                        </CommandItem>
                                    );
                                })}
                            </CommandGroup>
                        </div>
                        <CommandSeparator />
                        <CommandGroup>
                            {!isFulfilment && (
                                <ShortcutItem
                                    value="all-my-messages"
                                    icon={<MessagesSquare />}
                                    label={t('All my messages')}
                                    onSelect={() => go(messages().url)}
                                    trailing={
                                        waiting > 0 ? (
                                            <CountBadge count={waiting} />
                                        ) : null
                                    }
                                />
                            )}
                            <ShortcutItem
                                value="all-my-businesses"
                                icon={
                                    isPlatform && current ? (
                                        <ArrowLeft />
                                    ) : (
                                        <LayoutGrid />
                                    )
                                }
                                label={
                                    isPlatform
                                        ? current
                                            ? t('Back to the platform')
                                            : t('Manage businesses')
                                        : t('All my businesses')
                                }
                                onSelect={() => go(allBusinesses().url)}
                            />
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

/**
 * Where he is right now, at the top of the list: the business he works
 * in, or none (the platform's own pages).
 */
function SwitcherHeading({
    current,
    isPlatform,
    count,
}: {
    current: { name: string; logo: string | null } | null;
    isPlatform: boolean;
    count: number;
}) {
    const { t } = useTranslation();

    return (
        <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-3">
            {current ? (
                <BusinessMark name={current.name} logo={current.logo} />
            ) : (
                <span className="flex size-8 flex-none items-center justify-center rounded-lg border border-dashed bg-card text-muted-foreground">
                    <Building2 className="size-4" aria-hidden />
                </span>
            )}
            <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                    {current ? t('Working in') : t('No business open')}
                </p>
                <p className="truncate text-sm font-semibold">
                    {current
                        ? current.name
                        : isPlatform
                          ? t('Open one to work inside it as its admin.')
                          : t('Open one to work inside it.')}
                </p>
            </div>
            <span className="flex-none rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums ring-1 ring-border">
                {count}
            </span>
        </div>
    );
}

function ShortcutItem({
    value,
    icon,
    label,
    trailing,
    onSelect,
}: {
    value: string;
    icon: ReactNode;
    label: string;
    trailing?: ReactNode;
    onSelect: () => void;
}) {
    return (
        <CommandItem value={value} className="gap-3" onSelect={onSelect}>
            <span className="flex size-8 flex-none items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
                {icon}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
            {trailing}
        </CommandItem>
    );
}

function CountBadge({ count }: { count: number }) {
    const { t } = useTranslation();

    return (
        <span className="flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-[#F2602F] px-1.5 text-[10px] leading-none font-bold text-white tabular-nums">
            {count > 99 ? '99+' : count}
            <span className="sr-only"> {t('unread messages')}</span>
        </span>
    );
}

/** A business's logo, or its first letters on a tinted square. */
function BusinessMark({
    name,
    logo,
    size = 'md',
}: {
    name: string;
    logo: string | null;
    size?: 'sm' | 'md';
}) {
    return (
        <Avatar
            className={cn(
                'flex-none',
                size === 'sm' ? 'size-6 rounded-full' : 'size-8 rounded-lg',
            )}
        >
            {logo && (
                <AvatarImage
                    src={logo}
                    alt=""
                    className="bg-white object-cover"
                />
            )}
            <AvatarFallback
                className={cn(
                    'bg-primary/15 font-bold text-primary',
                    size === 'sm'
                        ? 'rounded-full text-[10px]'
                        : 'rounded-lg text-xs',
                )}
            >
                {name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
        </Avatar>
    );
}
