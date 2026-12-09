import { Head } from '@inertiajs/react';
import { MessagesSquare, Plus, WifiOff } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import Heading from '@/components/heading';
import { ConversationList } from '@/components/messages/conversation-list';
import { NewConversationDialog } from '@/components/messages/new-conversation-dialog';
import { ThreadPane } from '@/components/messages/thread-pane';
import { Button } from '@/components/ui/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { useMessages } from '@/hooks/use-messages';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { ChatConversation, ChatLimits, ChatPerson } from '@/types/message';

export type MessagesBoardProps = {
    me: ChatPerson;
    /**
     * Conversations of every business at once: the account manager's
     * own menu and the super admin's. Inside a business it is false.
     */
    wide?: boolean;
    conversations: ChatConversation[];
    contacts: ChatPerson[];
    /** The admin and the account manager also read their team's conversations. */
    canOversee: boolean;
    limits: ChatLimits;
    /** The emojis a message can be reacted with. */
    reactions: string[];
    openWith: number | null;
    now: string;
};

/**
 * Messages: the conversations on the left, the open one on the right.
 * On a phone the two take turns.
 *
 * It is the app's usual page (heading, a bordered card); what is inside
 * the card is the chat. The same board serves a business's Messages
 * page, the account manager's and the super admin's: each brings its
 * own shell around it.
 */
export function MessagesBoard({
    me,
    wide = false,
    conversations,
    contacts,
    canOversee,
    limits,
    reactions,
    openWith,
    now,
}: MessagesBoardProps) {
    const { t } = useTranslation();
    const chat = useMessages({
        conversations,
        contacts,
        openWith,
        now,
        wide,
    });
    const [choosing, setChoosing] = useState(false);
    const frame = useRef<HTMLDivElement>(null);

    // The chat fills what is left of the screen between the shell's
    // header and, on an agent's phone, the menu bar at the bottom.
    // Neither is the same for everyone (a sidebar for the admin, a top
    // menu for agents, other shells for platform staff), so both are
    // measured, not assumed.
    useLayoutEffect(() => {
        const element = frame.current;

        if (!element) {
            return;
        }

        const fit = () => {
            const top = Math.max(
                0,
                Math.round(
                    element.getBoundingClientRect().top + window.scrollY,
                ),
            );

            const bar = document.querySelector('[data-bottom-bar]');
            const bottom = bar
                ? Math.round(bar.getBoundingClientRect().height)
                : 0;
            // The layout keeps room under every page for that bar; this
            // page ends exactly at it, so give the room back.
            const reserved = element.parentElement
                ? parseFloat(
                      getComputedStyle(element.parentElement).paddingBottom,
                  ) || 0
                : 0;

            element.style.height = `calc(100dvh - ${top + bottom}px)`;
            element.style.marginBottom = reserved ? `-${reserved}px` : '';
        };

        fit();
        window.addEventListener('resize', fit);

        return () => window.removeEventListener('resize', fit);
    }, []);

    const { thread } = chat;

    const talkingTo = useMemo(
        () =>
            new Set(
                chat.scope === 'mine'
                    ? chat.conversations
                          .map((conversation) => conversation.other?.id)
                          .filter((id): id is number => typeof id === 'number')
                    : [],
            ),
        [chat.conversations, chat.scope],
    );

    const openConversation = (conversation: ChatConversation) => {
        if (conversation.mine && conversation.other) {
            chat.open({ kind: 'user', id: conversation.other.id });
        } else {
            chat.open({ kind: 'conversation', id: conversation.id });
        }
    };

    const nobody = contacts.length === 0;
    const untouched =
        chat.conversations.length === 0 &&
        chat.scope === 'mine' &&
        chat.search === '';

    return (
        <>
            <Head title={t('Messages')} />

            <div
                ref={frame}
                className={cn(
                    'flex h-[calc(100dvh-3rem)] flex-col gap-4 p-4',
                    // On a phone an open conversation takes the whole screen.
                    thread && 'max-md:gap-0 max-md:p-0',
                )}
            >
                <div
                    className={cn(
                        'flex flex-none flex-wrap items-center justify-between gap-4',
                        thread && 'max-md:hidden',
                    )}
                >
                    <Heading
                        className="mb-0"
                        title={t('Messages')}
                        description={t(
                            'Write to the people you work with. Messages are kept for :days days.',
                            { days: limits.keepDays },
                        )}
                    />
                    <Button onClick={() => setChoosing(true)} disabled={nobody}>
                        <Plus />
                        {t('New conversation')}
                    </Button>
                </div>

                {chat.offline && (
                    <p
                        role="status"
                        className={cn(
                            'flex flex-none items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning-text',
                            thread && 'max-md:rounded-none max-md:border-x-0',
                        )}
                    >
                        <WifiOff className="size-4 flex-none" />
                        {t(chat.offline)}
                    </p>
                )}

                <div
                    className={cn(
                        'flex min-h-0 flex-1 overflow-hidden rounded-xl border bg-card shadow-xs',
                        thread && 'max-md:rounded-none max-md:border-0',
                    )}
                >
                    <aside
                        aria-label={t('Conversations')}
                        className={cn(
                            'flex w-full min-w-0 flex-col md:w-[340px] md:flex-none md:border-r',
                            thread && 'max-md:hidden',
                        )}
                    >
                        <ConversationList
                            conversations={chat.conversations}
                            me={me}
                            scope={chat.scope}
                            canOversee={canOversee}
                            wide={wide}
                            loading={chat.listLoading}
                            activeKey={thread?.key ?? null}
                            onScope={chat.setScope}
                            onSearch={chat.setSearch}
                            onOpen={openConversation}
                        />
                    </aside>

                    <div
                        className={cn(
                            'min-w-0 flex-1 flex-col',
                            thread ? 'flex' : 'hidden md:flex',
                        )}
                    >
                        {thread ? (
                            <ThreadPane
                                key={thread.key}
                                thread={thread}
                                pending={chat.pending}
                                me={me}
                                limits={limits}
                                reactionChoices={reactions}
                                onBack={chat.close}
                                onReload={chat.reload}
                                onLoadOlder={chat.loadOlder}
                                onSend={chat.send}
                                onRetry={chat.retry}
                                onDiscard={chat.discard}
                                onEdit={chat.edit}
                                onRemove={chat.remove}
                                onReact={chat.react}
                                editTimeLeft={chat.editTimeLeft}
                            />
                        ) : (
                            <Empty className="m-auto">
                                <EmptyHeader>
                                    <EmptyMedia variant="icon">
                                        <MessagesSquare />
                                    </EmptyMedia>
                                    <EmptyTitle>
                                        {nobody
                                            ? t('Nobody to write to yet')
                                            : untouched
                                              ? t('No conversations yet')
                                              : t('Choose a conversation')}
                                    </EmptyTitle>
                                    <EmptyDescription>
                                        {nobody
                                            ? wide
                                                ? t(
                                                      'The people you can write to appear here once they have an account.',
                                                  )
                                                : t(
                                                      'Messages are for the people of your business. They appear here once they are on the team.',
                                                  )
                                            : untouched
                                              ? wide
                                                  ? t(
                                                        'Ask a question, send a photo, agree on what comes next. Start with one person.',
                                                    )
                                                  : t(
                                                        'Ask about an order, send a photo of a parcel, agree on a delivery. Start with one person.',
                                                    )
                                              : t(
                                                    'Pick a conversation on the left, or start a new one.',
                                                )}
                                    </EmptyDescription>
                                </EmptyHeader>
                                {!nobody && (
                                    <EmptyContent>
                                        <Button
                                            variant={
                                                untouched
                                                    ? 'default'
                                                    : 'outline'
                                            }
                                            onClick={() => setChoosing(true)}
                                        >
                                            <Plus />
                                            {t('New conversation')}
                                        </Button>
                                    </EmptyContent>
                                )}
                            </Empty>
                        )}
                    </div>
                </div>
            </div>

            <NewConversationDialog
                open={choosing}
                onOpenChange={setChoosing}
                contacts={contacts}
                talkingTo={talkingTo}
                onPick={(person) => {
                    // Writing to someone happens in "my" conversations.
                    chat.setScope('mine');
                    chat.open({ kind: 'user', id: person.id }, person);
                }}
            />
        </>
    );
}
