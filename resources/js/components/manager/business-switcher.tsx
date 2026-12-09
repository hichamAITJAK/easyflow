import { router, usePage } from '@inertiajs/react';
import {
    Building2,
    Check,
    ChevronsUpDown,
    LayoutGrid,
    MessagesSquare,
} from 'lucide-react';
import { useState } from 'react';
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
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import { dashboard, messages } from '@/routes/manager';
import { open as openBusiness } from '@/routes/manager/businesses';
import type { PageProps } from '@/types';

/**
 * The account manager's way between his businesses, on every screen.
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

    const current = businesses.find((business) => business.open) ?? null;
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

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    role="combobox"
                    aria-expanded={open}
                    aria-label={
                        current
                            ? t('Working in :business. Switch business', {
                                  business: current.name,
                              })
                            : t('Choose a business')
                    }
                    disabled={switching !== null}
                    className={cn(
                        'flex h-8 max-w-[240px] min-w-0 items-center gap-2 rounded-full border pr-2 pl-1 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60',
                        current
                            ? 'border-primary/30 bg-primary/10 text-primary'
                            : 'bg-card text-foreground',
                    )}
                >
                    <BusinessMark
                        name={current?.name ?? null}
                        logo={current?.logo ?? null}
                    />
                    <span className="truncate">
                        {current ? current.name : t('Choose a business')}
                    </span>
                    {elsewhere && (
                        <span
                            className="size-2 flex-none rounded-full bg-[#F2602F]"
                            title={t('Unread messages elsewhere')}
                        />
                    )}
                    <ChevronsUpDown
                        className="size-3.5 flex-none opacity-60"
                        aria-hidden
                    />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-0">
                <Command>
                    {businesses.length > 6 && (
                        <CommandInput placeholder={t('Search a business')} />
                    )}
                    <CommandList>
                        <CommandEmpty>{t('No business found.')}</CommandEmpty>
                        <CommandGroup heading={t('My businesses')}>
                            {businesses.map((business) => (
                                <CommandItem
                                    key={business.id}
                                    value={`${business.name} ${business.id}`}
                                    className="gap-2.5"
                                    onSelect={() => switchTo(business.id)}
                                >
                                    <BusinessMark
                                        name={business.name}
                                        logo={business.logo}
                                    />
                                    <span className="min-w-0 flex-1 truncate">
                                        {business.name}
                                    </span>
                                    {(business.unread ?? 0) > 0 && (
                                        <span className="flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-[#F2602F] px-1.5 text-[10px] leading-none font-bold text-white tabular-nums">
                                            {business.unread}
                                            <span className="sr-only">
                                                {' '}
                                                {t('unread messages')}
                                            </span>
                                        </span>
                                    )}
                                    <Check
                                        className={cn(
                                            'size-4',
                                            !business.open && 'opacity-0',
                                        )}
                                    />
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator />
                        <CommandGroup>
                            <CommandItem
                                value="all-my-messages"
                                className="gap-2.5"
                                onSelect={() => {
                                    setOpen(false);
                                    router.visit(messages().url);
                                }}
                            >
                                <MessagesSquare className="size-4" />
                                <span className="min-w-0 flex-1 truncate">
                                    {t('All my messages')}
                                </span>
                                {waiting > 0 && (
                                    <span className="flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-[#F2602F] px-1.5 text-[10px] leading-none font-bold text-white tabular-nums">
                                        {waiting > 99 ? '99+' : waiting}
                                        <span className="sr-only">
                                            {' '}
                                            {t('unread messages')}
                                        </span>
                                    </span>
                                )}
                            </CommandItem>
                            <CommandItem
                                value="all-my-businesses"
                                className="gap-2.5"
                                onSelect={() => {
                                    setOpen(false);
                                    router.visit(dashboard().url);
                                }}
                            >
                                <LayoutGrid className="size-4" />
                                {t('All my businesses')}
                            </CommandItem>
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

function BusinessMark({
    name,
    logo,
}: {
    name: string | null;
    logo: string | null;
}) {
    return (
        <Avatar className="size-6 flex-none rounded-full">
            {logo && (
                <AvatarImage
                    src={logo}
                    alt=""
                    className="bg-white object-cover"
                />
            )}
            <AvatarFallback className="rounded-full bg-primary/15 text-[10px] font-bold text-primary">
                {name ? (
                    name.slice(0, 2).toUpperCase()
                ) : (
                    <Building2 className="size-3.5" />
                )}
            </AvatarFallback>
        </Avatar>
    );
}
