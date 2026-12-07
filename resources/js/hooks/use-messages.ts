import { useCallback, useEffect, useRef, useState } from 'react';
import {
    deleteMessage,
    editMessage,
    fetchFeed,
    fetchThread,
    MessagesApiError,
    reactToMessage,
    sendMessage,
} from '@/lib/messages-api';
import { setMessagesUnread } from '@/lib/messages-unread';
import type {
    ChatConversation,
    ChatMessage,
    ChatOrder,
    ChatPerson,
    ChatReaction,
    ChatTarget,
    ChatThread,
    PendingMessage,
} from '@/types/message';

export type ChatScope = 'mine' | 'team';

export type ThreadState = {
    key: string;
    target: ChatTarget;
    status: 'loading' | 'ready' | 'error';
    conversationId: number | null;
    /** The person written to; null when reading a team conversation. */
    other: ChatPerson | null;
    /** Both people of a conversation being read. */
    people: ChatPerson[];
    messages: ChatMessage[];
    hasMore: boolean;
    loadingOlder: boolean;
    firstUnreadId: number | null;
    canWrite: boolean;
    canLinkOrders: boolean;
};

export type Draft = {
    body: string;
    file: File | null;
    order: ChatOrder | null;
    replyTo: ChatMessage | null;
};

/** How often the page asks for news while someone is around, then idle. */
const ACTIVE_EVERY = 5_000;
const IDLE_EVERY = 12_000;
/** Quiet rounds before slowing down. */
const IDLE_AFTER = 12;

export const targetKey = (target: ChatTarget): string =>
    `${target.kind === 'user' ? 'u' : 'c'}:${target.id}`;

function loadingThread(
    target: ChatTarget,
    known?: ChatConversation | null,
    person?: ChatPerson | null,
): ThreadState {
    return {
        key: targetKey(target),
        target,
        status: 'loading',
        conversationId: known?.id ?? null,
        other: person ?? known?.other ?? null,
        people: known?.people ?? [],
        messages: [],
        hasMore: false,
        loadingOlder: false,
        firstUnreadId: null,
        canWrite: false,
        canLinkOrders: false,
    };
}

/** What the list shows, as one string: equal strings, nothing to redraw. */
function listStamp(list: ChatConversation[]): string {
    return list
        .map(
            (item) =>
                `${item.id}:${item.last_message_at}:${item.unread}:${item.preview?.sender_id ?? ''}:${item.preview?.body ?? ''}:${item.preview?.deleted ? 1 : 0}:${item.other?.active ?? ''}`,
        )
        .join('|');
}

/** Add or replace messages by id, keeping them in order. */
function merge(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    if (incoming.length === 0) {
        return current;
    }

    const byId = new Map(current.map((message) => [message.id, message]));
    incoming.forEach((message) => byId.set(message.id, message));

    return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * The state of the Messages page: the list, the open conversation, what
 * is being sent, and the loop that asks the server for news.
 */
export function useMessages(options: {
    conversations: ChatConversation[];
    contacts: ChatPerson[];
    openWith: number | null;
    now: string;
    /** Conversations of every business at once (see lib/messages-api). */
    wide?: boolean;
}) {
    const wide = options.wide ?? false;
    const [scope, setScopeState] = useState<ChatScope>('mine');
    const [search, setSearchState] = useState('');
    const [conversations, setConversations] = useState(options.conversations);
    const [listLoading, setListLoading] = useState(false);
    const [offline, setOffline] = useState<string | null>(null);
    const [pending, setPending] = useState<Record<string, PendingMessage[]>>(
        {},
    );

    const initialTarget: ChatTarget | null = options.openWith
        ? { kind: 'user', id: options.openWith }
        : null;

    const [thread, setThread] = useState<ThreadState | null>(() =>
        initialTarget
            ? loadingThread(
                  initialTarget,
                  options.conversations.find(
                      (conversation) =>
                          conversation.other?.id === initialTarget.id,
                  ),
                  options.contacts.find(
                      (person) => person.id === initialTarget.id,
                  ),
              )
            : null,
    );

    /** Until when each of my messages can be edited, on this clock. */
    const editUntil = useRef(new Map<number, number>());
    /** The server's time at its last answer: "anything changed since?" */
    const since = useRef<string | null>(options.now);
    const live = useRef({ scope, search, thread, conversations });
    const quiet = useRef(0);
    const timer = useRef<number | null>(null);
    const loading = useRef<AbortController | null>(null);
    const pollNow = useRef<() => void>(() => undefined);

    useEffect(() => {
        live.current = { scope, search, thread, conversations };
    });

    const noteDeadlines = useCallback((messages: ChatMessage[]) => {
        const now = Date.now();

        messages.forEach((message) => {
            if (message.edit_seconds > 0) {
                editUntil.current.set(
                    message.id,
                    now + message.edit_seconds * 1000,
                );
            } else {
                editUntil.current.delete(message.id);
            }
        });
    }, []);

    const editTimeLeft = useCallback(
        (id: number): number =>
            Math.max(0, (editUntil.current.get(id) ?? 0) - Date.now()),
        [],
    );

    const applyThread = useCallback(
        (key: string, data: ChatThread) => {
            noteDeadlines(data.messages);
            since.current = data.now;

            if (typeof data.unread === 'number') {
                setMessagesUnread(data.unread);
            }

            setThread((current) =>
                current && current.key === key
                    ? {
                          ...current,
                          status: 'ready',
                          conversationId: data.conversation?.id ?? null,
                          other: data.other ?? current.other,
                          people: data.conversation?.people ?? current.people,
                          messages: data.messages,
                          hasMore: data.has_more,
                          firstUnreadId: data.first_unread_id,
                          canWrite: data.can_write,
                          canLinkOrders: data.can_link_orders,
                      }
                    : current,
            );
        },
        [noteDeadlines],
    );

    /** Fetch a conversation. Sets no state itself until the answer. */
    const load = useCallback(
        (target: ChatTarget) => {
            const key = targetKey(target);

            loading.current?.abort();
            const controller = new AbortController();
            loading.current = controller;

            fetchThread(target, wide, undefined, controller.signal)
                .then((data) => applyThread(key, data))
                .catch((error) => {
                    if (
                        error instanceof DOMException &&
                        error.name === 'AbortError'
                    ) {
                        return;
                    }

                    setThread((current) =>
                        current && current.key === key
                            ? { ...current, status: 'error' }
                            : current,
                    );
                });
        },
        [applyThread, wide],
    );

    // A link that opens one person's conversation.
    useEffect(() => {
        if (initialTarget) {
            load(initialTarget);
        }
        // Once, on arrival.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const open = useCallback(
        (target: ChatTarget, person?: ChatPerson | null) => {
            const key = targetKey(target);

            if (live.current.thread?.key === key) {
                return;
            }

            const known = live.current.conversations.find((conversation) =>
                target.kind === 'user'
                    ? conversation.mine && conversation.other?.id === target.id
                    : conversation.id === target.id,
            );

            setThread(loadingThread(target, known, person));

            // Opening it reads it: do not wait for the server to say so.
            if (target.kind === 'user') {
                setConversations((list) =>
                    list.map((conversation) =>
                        conversation.mine &&
                        conversation.other?.id === target.id
                            ? { ...conversation, unread: 0 }
                            : conversation,
                    ),
                );
            }

            load(target);
        },
        [load],
    );

    const close = useCallback(() => {
        loading.current?.abort();
        setThread(null);
    }, []);

    const reload = useCallback(() => {
        const current = live.current.thread;

        if (current) {
            setThread({ ...current, status: 'loading' });
            load(current.target);
        }
    }, [load]);

    const loadOlder = useCallback(() => {
        const current = live.current.thread;

        if (
            !current ||
            current.status !== 'ready' ||
            !current.hasMore ||
            current.loadingOlder ||
            current.messages.length === 0
        ) {
            return;
        }

        const key = current.key;
        setThread({ ...current, loadingOlder: true });

        fetchThread(current.target, wide, current.messages[0].id)
            .then((data) => {
                noteDeadlines(data.messages);
                setThread((state) =>
                    state && state.key === key
                        ? {
                              ...state,
                              loadingOlder: false,
                              hasMore: data.has_more,
                              messages: merge(state.messages, data.messages),
                          }
                        : state,
                );
            })
            .catch(() =>
                setThread((state) =>
                    state && state.key === key
                        ? { ...state, loadingOlder: false }
                        : state,
                ),
            );
    }, [noteDeadlines, wide]);

    // The loop: ask for news, wait, ask again. It rests while the tab is
    // hidden and slows down when nothing has happened for a minute.
    useEffect(() => {
        let stopped = false;
        let running: AbortController | null = null;

        const schedule = () => {
            if (stopped) {
                return;
            }

            if (timer.current !== null) {
                window.clearTimeout(timer.current);
            }

            timer.current = window.setTimeout(
                run,
                quiet.current >= IDLE_AFTER ? IDLE_EVERY : ACTIVE_EVERY,
            );
        };

        const run = () => {
            if (stopped) {
                return;
            }

            if (document.visibilityState !== 'visible') {
                schedule();

                return;
            }

            const asked = live.current;
            const open =
                asked.thread && asked.thread.status === 'ready'
                    ? asked.thread
                    : null;
            const after = open?.messages.length
                ? open.messages[open.messages.length - 1].id
                : 0;

            running?.abort();
            running = new AbortController();

            fetchFeed(
                {
                    scope: asked.scope,
                    wide,
                    search: asked.search,
                    target: open?.target ?? null,
                    after,
                    since: since.current,
                    // Reading happens in one's own conversations only.
                    seen: open?.target.kind === 'user',
                },
                running.signal,
            )
                .then((data) => {
                    if (stopped) {
                        return;
                    }

                    const now = live.current;
                    let news = false;

                    setOffline(null);
                    setMessagesUnread(data.unread);

                    // The list answers the question that was asked: skip
                    // it when the person has since changed tab or search.
                    if (
                        now.scope === asked.scope &&
                        now.search === asked.search
                    ) {
                        setListLoading(false);

                        // Unchanged lists keep their identity, so the
                        // page does not redraw every few seconds.
                        if (
                            listStamp(now.conversations) !==
                            listStamp(data.conversations)
                        ) {
                            news = true;
                            setConversations(data.conversations);
                        }
                    }

                    if (data.thread && open && now.thread?.key === open.key) {
                        const incoming = data.thread.messages;
                        const conversationId = data.thread.conversation_id;

                        noteDeadlines(incoming);

                        if (
                            incoming.length > 0 ||
                            now.thread.conversationId !== conversationId
                        ) {
                            news = news || incoming.length > 0;
                            setThread((state) =>
                                state && state.key === open.key
                                    ? {
                                          ...state,
                                          conversationId,
                                          messages: merge(
                                              state.messages,
                                              incoming,
                                          ),
                                      }
                                    : state,
                            );
                        }
                    }

                    // The next round asks what changed after this one,
                    // unless another conversation was opened meanwhile.
                    if ((now.thread?.key ?? null) === (open?.key ?? null)) {
                        since.current = data.now;
                    }

                    quiet.current = news ? 0 : quiet.current + 1;
                })
                .catch((error) => {
                    if (
                        stopped ||
                        (error instanceof DOMException &&
                            error.name === 'AbortError')
                    ) {
                        return;
                    }

                    setListLoading(false);
                    setOffline(
                        error instanceof MessagesApiError
                            ? error.message
                            : 'No connection. Check the network and try again.',
                    );
                })
                .finally(schedule);
        };

        pollNow.current = () => {
            quiet.current = 0;
            run();
        };

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                pollNow.current();
            }
        };

        document.addEventListener('visibilitychange', onVisible);
        schedule();

        return () => {
            stopped = true;
            running?.abort();
            document.removeEventListener('visibilitychange', onVisible);

            if (timer.current !== null) {
                window.clearTimeout(timer.current);
            }
        };
    }, [noteDeadlines, wide]);

    const setScope = useCallback((next: ChatScope) => {
        if (live.current.scope === next) {
            return;
        }

        live.current = { ...live.current, scope: next };
        setScopeState(next);
        setListLoading(true);
        pollNow.current();
    }, []);

    const setSearch = useCallback((next: string) => {
        const value = next.trim();

        if (live.current.search === value) {
            return;
        }

        live.current = { ...live.current, search: value };
        setSearchState(value);
        setListLoading(true);
        pollNow.current();
    }, []);

    const deliver = useCallback(
        (key: string, recipientId: number, item: PendingMessage) => {
            sendMessage(
                recipientId,
                {
                    body: item.body,
                    file: item.file,
                    orderId: item.order?.id ?? null,
                    replyToId: item.replyTo?.id ?? null,
                },
                wide,
            )
                .then(({ message, conversation }) => {
                    noteDeadlines([message]);

                    if (item.preview) {
                        URL.revokeObjectURL(item.preview);
                    }

                    setPending((all) => ({
                        ...all,
                        [key]: (all[key] ?? []).filter(
                            (entry) => entry.key !== item.key,
                        ),
                    }));

                    setThread((state) =>
                        state && state.key === key
                            ? {
                                  ...state,
                                  conversationId: conversation.id,
                                  firstUnreadId: null,
                                  messages: merge(state.messages, [message]),
                              }
                            : state,
                    );

                    // My own list, unfiltered: the conversation moves to
                    // the top right away. Otherwise the next round tells.
                    if (
                        live.current.scope === 'mine' &&
                        live.current.search === ''
                    ) {
                        setConversations((list) => [
                            conversation,
                            ...list.filter(
                                (entry) => entry.id !== conversation.id,
                            ),
                        ]);
                    }

                    quiet.current = 0;
                })
                .catch((error) => {
                    setPending((all) => ({
                        ...all,
                        [key]: (all[key] ?? []).map((entry) =>
                            entry.key === item.key
                                ? {
                                      ...entry,
                                      status: 'failed' as const,
                                      error:
                                          error instanceof MessagesApiError
                                              ? error.message
                                              : null,
                                  }
                                : entry,
                        ),
                    }));
                });
        },
        [noteDeadlines, wide],
    );

    const send = useCallback(
        (draft: Draft) => {
            const current = live.current.thread;

            if (!current || current.target.kind !== 'user') {
                return;
            }

            const item: PendingMessage = {
                key: `p${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
                body: draft.body.trim(),
                file: draft.file,
                preview: draft.file ? URL.createObjectURL(draft.file) : null,
                order: draft.order,
                replyTo: draft.replyTo,
                status: 'sending',
                error: null,
                created_at: new Date().toISOString(),
            };

            setPending((all) => ({
                ...all,
                [current.key]: [...(all[current.key] ?? []), item],
            }));

            deliver(current.key, current.target.id, item);
        },
        [deliver],
    );

    const retry = useCallback(
        (itemKey: string) => {
            const current = live.current.thread;

            if (!current || current.target.kind !== 'user') {
                return;
            }

            const item = (pending[current.key] ?? []).find(
                (entry) => entry.key === itemKey,
            );

            if (!item) {
                return;
            }

            const again: PendingMessage = {
                ...item,
                status: 'sending',
                error: null,
            };

            setPending((all) => ({
                ...all,
                [current.key]: (all[current.key] ?? []).map((entry) =>
                    entry.key === itemKey ? again : entry,
                ),
            }));

            deliver(current.key, current.target.id, again);
        },
        [deliver, pending],
    );

    const discard = useCallback((itemKey: string) => {
        const current = live.current.thread;

        if (!current) {
            return;
        }

        setPending((all) => {
            const item = (all[current.key] ?? []).find(
                (entry) => entry.key === itemKey,
            );

            if (item?.preview) {
                URL.revokeObjectURL(item.preview);
            }

            return {
                ...all,
                [current.key]: (all[current.key] ?? []).filter(
                    (entry) => entry.key !== itemKey,
                ),
            };
        });
    }, []);

    const replace = useCallback(
        (message: ChatMessage) => {
            noteDeadlines([message]);
            setThread((state) =>
                state?.messages.some((entry) => entry.id === message.id)
                    ? { ...state, messages: merge(state.messages, [message]) }
                    : state,
            );
        },
        [noteDeadlines],
    );

    const edit = useCallback(
        (id: number, body: string) =>
            editMessage(id, body, wide).then(({ message }) => replace(message)),
        [replace, wide],
    );

    const remove = useCallback(
        (id: number) =>
            deleteMessage(id).then(({ message }) => replace(message)),
        [replace],
    );

    /**
     * React at once on screen, then keep what the server says; on failure
     * the message goes back as it was.
     */
    const react = useCallback(
        (message: ChatMessage, emoji: string, you: string) => {
            replace({
                ...message,
                reactions: toggleReaction(message.reactions, emoji, you),
            });

            return reactToMessage(message.id, emoji, wide)
                .then(({ message: saved }) => replace(saved))
                .catch((error: unknown) => {
                    replace(message);

                    throw error;
                });
        },
        [replace, wide],
    );

    return {
        scope,
        setScope,
        search,
        setSearch,
        conversations,
        listLoading,
        offline,
        thread,
        pending: thread ? (pending[thread.key] ?? []) : [],
        open,
        close,
        reload,
        loadOlder,
        send,
        retry,
        discard,
        edit,
        remove,
        react,
        editTimeLeft,
    };
}

/** One reaction per person: the same emoji takes it back, another replaces it. */
function toggleReaction(
    reactions: ChatReaction[],
    emoji: string,
    you: string,
): ChatReaction[] {
    const previous = reactions.find((reaction) => reaction.mine)?.emoji;
    const without = reactions
        .map((reaction) =>
            reaction.mine
                ? {
                      ...reaction,
                      mine: false,
                      count: reaction.count - 1,
                      names: reaction.names.filter((name) => name !== you),
                  }
                : reaction,
        )
        .filter((reaction) => reaction.count > 0);

    if (previous === emoji) {
        return without;
    }

    if (without.some((reaction) => reaction.emoji === emoji)) {
        return without.map((reaction) =>
            reaction.emoji === emoji
                ? {
                      ...reaction,
                      mine: true,
                      count: reaction.count + 1,
                      names: [...reaction.names, you],
                  }
                : reaction,
        );
    }

    return [...without, { emoji, count: 1, mine: true, names: [you] }];
}
