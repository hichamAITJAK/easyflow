import { ArrowLeft, Eye, ImagePlus, RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    PairAvatar,
    PersonAvatar,
    usePersonLine,
} from '@/components/messages/chat-person';
import { clock, dayLabel, sameDay } from '@/components/messages/chat-time';
import { Composer } from '@/components/messages/composer';
import type { ComposerHandle } from '@/components/messages/composer';
import { MessageRow, PendingRow } from '@/components/messages/message-row';
import type { BubbleTone } from '@/components/messages/message-row';
import { PhotoViewer } from '@/components/messages/photo-viewer';
import { OrderViewDialog } from '@/components/orders/order-view-dialog';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import type { Draft, ThreadState } from '@/hooks/use-messages';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import { show as showOrder } from '@/routes/orders';
import type { Order } from '@/types';
import type {
    ChatLimits,
    ChatMessage,
    ChatOrder,
    ChatPerson,
    PendingMessage,
} from '@/types/message';

/** Messages from one person within this long read as one run. */
const RUN_MS = 10 * 60_000;
/** Closer than this to the end counts as "at the end". */
const NEAR_END = 140;

/**
 * The right pane: one conversation. Written in when it is one's own,
 * read only when it is a conversation of the team.
 */
export function ThreadPane({
    thread,
    pending,
    me,
    limits,
    onBack,
    onReload,
    onLoadOlder,
    onSend,
    onRetry,
    onDiscard,
    onEdit,
    onRemove,
    onReact,
    reactionChoices,
    editTimeLeft,
}: {
    thread: ThreadState;
    pending: PendingMessage[];
    me: ChatPerson;
    limits: ChatLimits;
    onBack: () => void;
    onReload: () => void;
    onLoadOlder: () => void;
    onSend: (draft: Draft) => void;
    onRetry: (key: string) => void;
    onDiscard: (key: string) => void;
    onEdit: (id: number, body: string) => Promise<void>;
    onRemove: (id: number) => Promise<void>;
    onReact: (
        message: ChatMessage,
        emoji: string,
        you: string,
    ) => Promise<void>;
    reactionChoices: string[];
    editTimeLeft: (id: number) => number;
}) {
    const { t, locale } = useTranslation();
    const line = usePersonLine();

    const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
    const [deleting, setDeleting] = useState<ChatMessage | null>(null);
    const [photoIndex, setPhotoIndex] = useState<number | null>(null);
    const [order, setOrder] = useState<Order | null>(null);
    const [dropping, setDropping] = useState(false);

    const body = useRef<HTMLDivElement>(null);
    const composer = useRef<ComposerHandle>(null);
    /** Whether the reader is at the end, so new messages may pull them down. */
    const atEnd = useRef(true);
    const before = useRef({ height: 0, firstId: 0, lastId: 0, pending: 0 });
    const placed = useRef<string | null>(null);

    const own = thread.target.kind === 'user';
    const { messages, other, people } = thread;

    const persons = useMemo(() => {
        const map = new Map<number, ChatPerson>([[me.id, me]]);

        if (other) {
            map.set(other.id, other);
        }

        people.forEach((person) => map.set(person.id, person));

        return map;
    }, [me, other, people]);

    const nameOf = (id: number) =>
        own && id === me.id ? t('You') : (persons.get(id)?.name ?? '');

    const toneOf = (senderId: number): BubbleTone => {
        if (own) {
            return senderId === me.id ? 'mine' : 'theirs';
        }

        return senderId === people[0]?.id ? 'theirs' : 'second';
    };

    const photos = useMemo(
        () =>
            messages
                .filter((message) => message.image && !message.deleted)
                .map((message) => ({
                    id: message.id,
                    url: message.image!.url,
                    senderId: message.sender_id,
                    created_at: message.created_at,
                })),
        [messages],
    );

    // Where the reader is put: at the first unread message when the
    // conversation opens, kept in place when older messages arrive above,
    // and pulled to the end by a new message only when already there.
    useLayoutEffect(() => {
        const element = body.current;

        if (!element || thread.status !== 'ready') {
            return;
        }

        const firstId = messages[0]?.id ?? 0;
        const lastId = messages[messages.length - 1]?.id ?? 0;
        const was = before.current;

        if (placed.current !== thread.key) {
            placed.current = thread.key;

            const mark = element.querySelector('[data-new-messages]');

            if (mark instanceof HTMLElement) {
                element.scrollTop = Math.max(0, mark.offsetTop - 64);
                atEnd.current =
                    element.scrollHeight -
                        element.scrollTop -
                        element.clientHeight <
                    NEAR_END;
            } else {
                element.scrollTop = element.scrollHeight;
                atEnd.current = true;
            }
        } else if (firstId !== was.firstId && lastId === was.lastId) {
            // Older messages were added above: stay on the same message.
            element.scrollTop += element.scrollHeight - was.height;
        } else if (
            pending.length > was.pending ||
            (lastId !== was.lastId && atEnd.current)
        ) {
            element.scrollTop = element.scrollHeight;
            atEnd.current = true;
        }

        before.current = {
            height: element.scrollHeight,
            firstId,
            lastId,
            pending: pending.length,
        };
    }, [thread.key, thread.status, messages, pending.length]);

    // The pane changes height when a phone's keyboard opens or the
    // composer grows: someone reading the end stays at the end.
    useEffect(() => {
        const element = body.current;

        if (!element || typeof ResizeObserver === 'undefined') {
            return;
        }

        const observer = new ResizeObserver(() => {
            if (atEnd.current) {
                element.scrollTop = element.scrollHeight;
            }
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    // Esc leaves the reply being written.
    useEffect(() => {
        if (!replyTo) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setReplyTo(null);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [replyTo]);

    const onScroll = () => {
        const element = body.current;

        if (!element) {
            return;
        }

        atEnd.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            NEAR_END;

        if (element.scrollTop < 80) {
            onLoadOlder();
        }
    };

    const jumpTo = (id: number) => {
        const target = document.getElementById(`message-${id}`);

        if (!target) {
            return;
        }

        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target.animate([{ opacity: 0.35 }, { opacity: 1 }], {
            duration: 700,
            easing: 'ease-out',
        });
    };

    const openOrder = (card: ChatOrder) => {
        fetch(showOrder.url(card.id), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { order: Order } | null) => {
                if (data) {
                    setOrder(data.order);
                } else {
                    toast.error(t('This order cannot be opened.'));
                }
            })
            .catch(() => toast.error(t('This order cannot be opened.')));
    };

    const confirmDelete = () => {
        if (!deleting) {
            return;
        }

        const id = deleting.id;
        setDeleting(null);

        if (replyTo?.id === id) {
            setReplyTo(null);
        }

        onRemove(id)
            .then(() => toast.success(t('Message deleted')))
            .catch((error: unknown) =>
                toast.error(
                    t(
                        error instanceof Error
                            ? error.message
                            : 'Something went wrong. Try again.',
                    ),
                ),
            );
    };

    const title = other
        ? other.name
        : people.map((person) => person.name).join(' · ');

    // A conversation with platform staff is read by its two people alone.
    const staff = ['account_manager', 'super_admin'];
    const teamReadable =
        own && !staff.includes(me.role) && !staff.includes(other?.role ?? '');

    const lastMessage = messages[messages.length - 1];

    return (
        <section
            aria-label={title}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            onDragOver={(event) => {
                if (
                    own &&
                    thread.canWrite &&
                    event.dataTransfer.types.includes('Files')
                ) {
                    event.preventDefault();
                    setDropping(true);
                }
            }}
            onDragLeave={(event) => {
                if (
                    !event.currentTarget.contains(event.relatedTarget as Node)
                ) {
                    setDropping(false);
                }
            }}
            onDrop={(event) => {
                setDropping(false);

                const file = Array.from(event.dataTransfer.files).find((item) =>
                    item.type.startsWith('image/'),
                );

                if (own && thread.canWrite && file) {
                    event.preventDefault();
                    composer.current?.addPhoto(file);
                }
            }}
        >
            <header className="flex flex-none items-center gap-3 border-b bg-card px-3 py-2.5 sm:px-4">
                <Button
                    variant="ghost"
                    size="icon-lg"
                    onClick={onBack}
                    aria-label={t('Back to conversations')}
                    className="-ml-1 size-10 flex-none md:hidden"
                >
                    <ArrowLeft className="size-5" />
                </Button>

                {other ? (
                    <PersonAvatar person={other} />
                ) : (
                    <PairAvatar people={people} />
                )}

                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[15px] font-semibold">
                        {title}
                    </h2>
                    <p className="truncate text-xs text-muted-foreground">
                        {other
                            ? other.active
                                ? line(other)
                                : t('No longer on the team')
                            : people.map((person) => line(person)).join(' · ')}
                    </p>
                </div>

                {!own && (
                    <span className="flex flex-none items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                        <Eye className="size-3.5" aria-hidden />
                        {t('Reading only')}
                    </span>
                )}
            </header>

            <div
                ref={body}
                onScroll={onScroll}
                onLoadCapture={() => {
                    // A photo that finishes loading must not push the
                    // newest message out of view.
                    if (atEnd.current && body.current) {
                        body.current.scrollTop = body.current.scrollHeight;
                    }
                }}
                role="log"
                aria-live="polite"
                aria-busy={thread.status === 'loading'}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/40 px-3 pt-4 pb-3 sm:px-5"
            >
                {thread.status === 'loading' ? (
                    <ThreadSkeleton />
                ) : thread.status === 'error' ? (
                    <Empty className="m-auto">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <WifiOff />
                            </EmptyMedia>
                            <EmptyTitle>
                                {t('This conversation did not load')}
                            </EmptyTitle>
                            <EmptyDescription>
                                {t('Check the network and try again.')}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button variant="outline" onClick={onReload}>
                                <RefreshCw />
                                {t('Try again')}
                            </Button>
                        </EmptyContent>
                    </Empty>
                ) : (
                    <>
                        {thread.loadingOlder && (
                            <div className="flex justify-center py-2">
                                <Spinner />
                            </div>
                        )}

                        {!thread.hasMore && (
                            <p className="mx-auto mb-1 max-w-sm text-center text-xs text-balance text-muted-foreground">
                                {t(
                                    'Messages and photos are removed after :days days.',
                                    { days: limits.keepDays },
                                )}
                                {teamReadable &&
                                    ` ${t('Admins can read team conversations.')}`}
                            </p>
                        )}

                        {messages.length === 0 && pending.length === 0 && (
                            <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
                                {own && other
                                    ? t(
                                          'This is the start of your conversation with :name.',
                                          { name: other.name },
                                      )
                                    : t(
                                          'No messages left in this conversation.',
                                      )}
                            </p>
                        )}

                        {messages.map((message, index) => {
                            const previous = messages[index - 1];
                            const next = messages[index + 1];
                            const run = (
                                a: ChatMessage | undefined,
                                b: ChatMessage | undefined,
                            ) =>
                                Boolean(a && b) &&
                                a!.sender_id === b!.sender_id &&
                                sameDay(a!.created_at, b!.created_at) &&
                                Math.abs(
                                    new Date(b!.created_at).getTime() -
                                        new Date(a!.created_at).getTime(),
                                ) < RUN_MS;

                            const newDay =
                                !previous ||
                                !sameDay(
                                    previous.created_at,
                                    message.created_at,
                                );
                            const unreadFromHere =
                                thread.firstUnreadId === message.id;
                            const first =
                                newDay ||
                                unreadFromHere ||
                                !run(previous, message);
                            const last =
                                !run(message, next) ||
                                thread.firstUnreadId === next?.id;

                            return (
                                <div key={message.id} className="flex flex-col">
                                    {newDay && (
                                        <span className="mx-auto mt-4 mb-1 rounded-full border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                                            {dayLabel(
                                                message.created_at,
                                                locale,
                                                t,
                                            )}
                                        </span>
                                    )}
                                    {unreadFromHere && (
                                        <span
                                            data-new-messages
                                            className="mt-3 flex items-center gap-2.5 text-xs font-semibold text-primary before:h-px before:flex-1 before:bg-primary/25 after:h-px after:flex-1 after:bg-primary/25"
                                        >
                                            {t('New messages')}
                                        </span>
                                    )}
                                    <MessageRow
                                        message={message}
                                        tone={toneOf(message.sender_id)}
                                        sender={
                                            persons.get(message.sender_id) ??
                                            null
                                        }
                                        replyName={
                                            message.reply_to
                                                ? nameOf(
                                                      message.reply_to
                                                          .sender_id,
                                                  )
                                                : ''
                                        }
                                        showAvatar={last}
                                        showName={!own}
                                        showMeta={last}
                                        first={first}
                                        canWrite={own && thread.canWrite}
                                        editTimeLeft={editTimeLeft}
                                        maxLength={limits.length}
                                        onReply={() => {
                                            setReplyTo(message);
                                            composer.current?.focus();
                                        }}
                                        onSaveEdit={(text) =>
                                            onEdit(message.id, text)
                                        }
                                        onDelete={() => setDeleting(message)}
                                        reactionChoices={reactionChoices}
                                        onReact={(emoji) => {
                                            onReact(
                                                message,
                                                emoji,
                                                t('You'),
                                            ).catch(() =>
                                                toast.error(
                                                    t(
                                                        'The reaction was not saved. Try again.',
                                                    ),
                                                ),
                                            );
                                        }}
                                        onOpenPhoto={() =>
                                            setPhotoIndex(
                                                photos.findIndex(
                                                    (photo) =>
                                                        photo.id === message.id,
                                                ),
                                            )
                                        }
                                        onOpenOrder={openOrder}
                                        onJump={jumpTo}
                                    />
                                </div>
                            );
                        })}

                        {pending.map((item, index) => (
                            <PendingRow
                                key={item.key}
                                item={item}
                                first={
                                    index === 0 &&
                                    lastMessage?.sender_id !== me.id
                                }
                                onRetry={() => onRetry(item.key)}
                                onDiscard={() => onDiscard(item.key)}
                            />
                        ))}
                    </>
                )}
            </div>

            {own && thread.status === 'ready' && thread.canWrite && (
                <Composer
                    key={thread.key}
                    ref={composer}
                    conversationKey={thread.key}
                    limits={limits}
                    canLinkOrders={thread.canLinkOrders}
                    replyTo={replyTo}
                    replyName={replyTo ? nameOf(replyTo.sender_id) : ''}
                    onCancelReply={() => setReplyTo(null)}
                    onSend={onSend}
                />
            )}

            {own && thread.status === 'ready' && !thread.canWrite && (
                <p className="flex-none border-t bg-card px-4 py-3 text-center text-sm text-muted-foreground">
                    {t(
                        'You can read this conversation, but no longer write in it.',
                    )}
                </p>
            )}

            {!own && thread.status === 'ready' && (
                <p className="flex-none border-t bg-card px-4 py-3 text-center text-sm text-muted-foreground">
                    {t('Only :people can write in this conversation.', {
                        people: people
                            .map((person) => person.name)
                            .join(` ${t('and')} `),
                    })}
                </p>
            )}

            {dropping && (
                <div className="pointer-events-none absolute inset-2 z-10 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary/50 bg-card/90 text-sm font-semibold text-primary">
                    <ImagePlus className="size-7" />
                    {t('Drop the photo to add it')}
                </div>
            )}

            <AlertDialog
                open={deleting !== null}
                onOpenChange={(open) => !open && setDeleting(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('Delete this message?')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t(
                                'Everyone in the conversation will see “This message was deleted”. Its photo is removed for good.',
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={confirmDelete}
                        >
                            {t('Delete message')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <PhotoViewer
                photos={photos.map((photo) => ({
                    id: photo.id,
                    url: photo.url,
                    from: nameOf(photo.senderId),
                    when: `${dayLabel(photo.created_at, locale, t)} ${clock(photo.created_at, locale)}`,
                }))}
                index={photoIndex}
                onIndex={setPhotoIndex}
                onClose={() => setPhotoIndex(null)}
            />

            <OrderViewDialog
                open={order !== null}
                onOpenChange={(open) => !open && setOrder(null)}
                order={order}
                isAdmin={me.role === 'admin' || me.role === 'account_manager'}
            />
        </section>
    );
}

function ThreadSkeleton() {
    return (
        <div className="mt-auto flex flex-col gap-3" aria-hidden>
            {[
                ['w-48', false],
                ['w-64', false],
                ['w-40', true],
                ['w-56', false],
                ['w-52', true],
            ].map(([width, right], index) => (
                <Skeleton
                    key={index}
                    className={cn(
                        'h-10 rounded-2xl',
                        width as string,
                        right && 'self-end',
                    )}
                />
            ))}
        </div>
    );
}
