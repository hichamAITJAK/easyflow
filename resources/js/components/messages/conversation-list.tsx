import {
    Ban,
    Building2,
    Image as ImageIcon,
    Package,
    Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    PairAvatar,
    PersonAvatar,
    RoleTag,
} from '@/components/messages/chat-person';
import { listTime } from '@/components/messages/chat-time';
import {
    PILL_TABS_BADGE,
    PILL_TABS_LIST,
    PILL_TABS_TRIGGER,
} from '@/components/pill-tabs';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { ChatScope } from '@/hooks/use-messages';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { ChatConversation, ChatPerson } from '@/types/message';

type Filter = 'all' | 'unread' | 'team';

const firstName = (name: string) => name.trim().split(/\s+/u)[0] ?? name;

/**
 * The left pane: search, the tabs, and the conversations, newest first.
 *
 * "Team" is for the admin and the account manager only: the conversations
 * of their team, which they read without taking part. On the super
 * admin's own page the same tab is "Everyone": every conversation of the
 * platform.
 */
export function ConversationList({
    conversations,
    me,
    scope,
    canOversee,
    wide = false,
    loading,
    activeKey,
    onScope,
    onSearch,
    onOpen,
}: {
    conversations: ChatConversation[];
    me: ChatPerson;
    scope: ChatScope;
    canOversee: boolean;
    /** The page lists several businesses: oversight covers them all. */
    wide?: boolean;
    loading: boolean;
    /** "u:12" or "c:5": the conversation open on the right. */
    activeKey: string | null;
    onScope: (scope: ChatScope) => void;
    onSearch: (search: string) => void;
    onOpen: (conversation: ChatConversation) => void;
}) {
    const { t, locale } = useTranslation();
    const [query, setQuery] = useState('');
    const [unreadOnly, setUnreadOnly] = useState(false);
    const debounced = useDebouncedValue(query, 300);

    useEffect(() => {
        onSearch(debounced);
    }, [debounced, onSearch]);

    const filter: Filter =
        scope === 'team' ? 'team' : unreadOnly ? 'unread' : 'all';

    const waiting =
        scope === 'mine'
            ? conversations.filter((conversation) => conversation.unread > 0)
                  .length
            : 0;

    const shown =
        filter === 'unread'
            ? conversations.filter((conversation) => conversation.unread > 0)
            : conversations;

    const pick = (value: string) => {
        setUnreadOnly(value === 'unread');
        onScope(value === 'team' ? 'team' : 'mine');
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-none flex-col gap-2.5 border-b p-3">
                <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t('A person or words in a message')}
                        aria-label={t('Search conversations')}
                        autoComplete="off"
                        className="h-10 pl-9"
                    />
                </div>

                <Tabs value={filter} onValueChange={pick}>
                    <TabsList className={PILL_TABS_LIST}>
                        <TabsTrigger value="all" className={PILL_TABS_TRIGGER}>
                            {t('All')}
                        </TabsTrigger>
                        <TabsTrigger
                            value="unread"
                            className={PILL_TABS_TRIGGER}
                        >
                            <span>{t('Unread')}</span>
                            {waiting > 0 && (
                                <span className={PILL_TABS_BADGE}>
                                    {waiting}
                                </span>
                            )}
                        </TabsTrigger>
                        {canOversee && (
                            <TabsTrigger
                                value="team"
                                className={PILL_TABS_TRIGGER}
                            >
                                {wide ? t('Everyone') : t('Team')}
                            </TabsTrigger>
                        )}
                    </TabsList>
                </Tabs>
            </div>

            <div
                className="min-h-0 flex-1 overflow-y-auto p-1.5"
                aria-busy={loading}
            >
                {loading && shown.length === 0 ? (
                    <ListSkeleton />
                ) : shown.length === 0 ? (
                    <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                        {query.trim()
                            ? t('Nothing matches “:query”.', {
                                  query: query.trim(),
                              })
                            : filter === 'unread'
                              ? t('No unread messages.')
                              : filter === 'team'
                                ? wide
                                    ? t('Nobody has written to anyone yet.')
                                    : t(
                                          'Your team has not written to each other yet.',
                                      )
                                : t('No conversations yet.')}
                    </p>
                ) : (
                    <ul className="flex flex-col gap-0.5">
                        {shown.map((conversation) => {
                            const key = conversation.mine
                                ? `u:${conversation.other?.id}`
                                : `c:${conversation.id}`;

                            return (
                                <li key={conversation.id}>
                                    <Row
                                        conversation={conversation}
                                        me={me}
                                        active={key === activeKey}
                                        onOpen={() => onOpen(conversation)}
                                        time={
                                            conversation.last_message_at
                                                ? listTime(
                                                      conversation.last_message_at,
                                                      locale,
                                                      t,
                                                  )
                                                : ''
                                        }
                                    />
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}

function Row({
    conversation,
    me,
    active,
    time,
    onOpen,
}: {
    conversation: ChatConversation;
    me: ChatPerson;
    active: boolean;
    time: string;
    onOpen: () => void;
}) {
    const { t } = useTranslation();
    const { other, people, preview, unread } = conversation;

    const title = other
        ? other.name
        : people.map((person) => person.name).join(' · ');

    // Who wrote the last message: "You" for me, a first name when the
    // conversation is one being read.
    const author = !preview
        ? ''
        : preview.sender_id === me.id
          ? `${t('You')}: `
          : other
            ? ''
            : `${firstName(people.find((person) => person.id === preview.sender_id)?.name ?? '')}: `;

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-current={active ? 'true' : undefined}
            className={cn(
                'flex w-full items-start gap-3 rounded-lg p-2.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                active && 'bg-accent hover:bg-accent',
            )}
        >
            {other ? (
                <PersonAvatar person={other} />
            ) : (
                <PairAvatar people={people} />
            )}

            <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                    <span
                        className={cn(
                            'min-w-0 flex-1 truncate text-sm font-semibold',
                            other && !other.active && 'text-muted-foreground',
                        )}
                    >
                        {title}
                    </span>
                    <span className="flex-none text-xs text-muted-foreground tabular-nums">
                        {time}
                    </span>
                </span>

                <span className="mt-0.5 flex items-center gap-2">
                    <span
                        className={cn(
                            'flex min-w-0 flex-1 items-center gap-1 text-[13px] text-muted-foreground',
                            unread > 0 && 'font-semibold text-foreground',
                        )}
                    >
                        {preview?.deleted ? (
                            <>
                                <Ban className="size-3.5 flex-none" />
                                <span className="truncate italic">
                                    {t('This message was deleted')}
                                </span>
                            </>
                        ) : preview ? (
                            <>
                                {preview.image && (
                                    <ImageIcon className="size-3.5 flex-none" />
                                )}
                                {preview.order && !preview.image && (
                                    <Package className="size-3.5 flex-none" />
                                )}
                                <span className="truncate" dir="auto">
                                    {author}
                                    {[
                                        preview.order,
                                        preview.body ??
                                            (preview.image && !preview.order
                                                ? t('Photo')
                                                : null),
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </span>
                            </>
                        ) : null}
                    </span>
                    {unread > 0 && (
                        <span className="flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground tabular-nums">
                            {unread > 99 ? '99+' : unread}
                            <span className="sr-only">
                                {' '}
                                {t('unread messages')}
                            </span>
                        </span>
                    )}
                </span>

                <span className="mt-1.5 flex flex-wrap gap-1">
                    {other ? (
                        <>
                            <RoleTag role={other.role} />
                            {/* Several businesses in one list: say
                                which one this person is from. */}
                            {other.business && (
                                <span className="inline-flex h-5 max-w-full min-w-0 items-center gap-1 rounded-full border px-2 text-[11px] leading-none font-medium text-muted-foreground">
                                    <Building2
                                        className="size-3 flex-none"
                                        aria-hidden
                                    />
                                    <span className="truncate">
                                        {other.business}
                                    </span>
                                </span>
                            )}
                        </>
                    ) : (
                        <>
                            {people.map((person) => (
                                <RoleTag key={person.id} role={person.role} />
                            ))}
                            {/* Read from the platform: which business. */}
                            {people.find((person) => person.business)
                                ?.business && (
                                <span className="inline-flex h-5 max-w-full min-w-0 items-center gap-1 rounded-full border px-2 text-[11px] leading-none font-medium text-muted-foreground">
                                    <Building2
                                        className="size-3 flex-none"
                                        aria-hidden
                                    />
                                    <span className="truncate">
                                        {
                                            people.find(
                                                (person) => person.business,
                                            )?.business
                                        }
                                    </span>
                                </span>
                            )}
                        </>
                    )}
                </span>
            </span>
        </button>
    );
}

function ListSkeleton() {
    return (
        <div className="flex flex-col gap-0.5" aria-hidden>
            {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="flex gap-3 p-2.5">
                    <Skeleton className="size-10 flex-none rounded-full" />
                    <div className="flex-1 space-y-2 py-1">
                        <Skeleton className="h-3.5 w-3/5" />
                        <Skeleton className="h-3 w-4/5" />
                    </div>
                </div>
            ))}
        </div>
    );
}
