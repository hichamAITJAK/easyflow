import {
    AlertCircle,
    Ban,
    Clock,
    Copy,
    CornerUpLeft,
    Image as ImageIcon,
    MoreHorizontal,
    Package,
    Pencil,
    Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PersonAvatar } from '@/components/messages/chat-person';
import { clock } from '@/components/messages/chat-time';
import { ReactionChips, ReactionPicker } from '@/components/messages/emoji';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import {
    confirmationStatusColors,
    confirmationStatusLabels,
    deliveryStatusColors,
    deliveryStatusLabels,
    statusChipClass,
} from '@/lib/order-status';
import { cn } from '@/lib/utils';
import type {
    ChatMessage,
    ChatOrder,
    ChatPerson,
    PendingMessage,
} from '@/types/message';

/**
 * Which side and colour a bubble takes: mine on the right in the brand
 * colour, the other person's on the left. A conversation being read has
 * no "mine": its second person sits on the right in a quiet tint.
 */
export type BubbleTone = 'mine' | 'theirs' | 'second';

const BUBBLE: Record<BubbleTone, string> = {
    mine: 'rounded-br-md bg-primary text-primary-foreground',
    theirs: 'rounded-bl-md border bg-card text-card-foreground',
    second: 'rounded-br-md bg-secondary text-secondary-foreground',
};

const money = (value: number) =>
    value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

export function OrderCard({
    order,
    onOpen,
    className,
}: {
    order: ChatOrder;
    onOpen?: (order: ChatOrder) => void;
    className?: string;
}) {
    const { t } = useTranslation();

    const status = order.delivery_status
        ? {
              label: deliveryStatusLabels[order.delivery_status],
              color: deliveryStatusColors[order.delivery_status],
          }
        : order.confirmation_status
          ? {
                label: confirmationStatusLabels[order.confirmation_status],
                color: confirmationStatusColors[order.confirmation_status],
            }
          : null;

    const details = [order.customer, order.city, `${money(order.total)} MAD`]
        .filter(Boolean)
        .join(' · ');

    const body = (
        <>
            <span className="flex size-9 flex-none items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Package className="size-[18px]" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold tabular-nums">
                    {order.reference}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                    {details}
                </span>
            </span>
            {status && (
                <Badge
                    variant="outline"
                    className={cn(statusChipClass, 'py-0.5', status.color)}
                >
                    {t(status.label)}
                </Badge>
            )}
        </>
    );

    const shell =
        'flex w-full min-w-[230px] items-center gap-2.5 rounded-xl border bg-card p-2.5 text-card-foreground';

    if (order.can_open && onOpen) {
        return (
            <button
                type="button"
                onClick={() => onOpen(order)}
                title={t('Open order')}
                className={cn(
                    shell,
                    'outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                    className,
                )}
            >
                {body}
            </button>
        );
    }

    return <div className={cn(shell, className)}>{body}</div>;
}

/** The message being answered, shown above the answer. */
function Quote({
    name,
    text,
    image,
    tone,
    onJump,
}: {
    name: string;
    text: string;
    image: boolean;
    tone: BubbleTone;
    onJump?: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onJump}
            className={cn(
                'mb-1.5 flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                tone === 'mine'
                    ? 'bg-primary-foreground/15'
                    : 'bg-foreground/[0.06]',
            )}
        >
            <span className="font-semibold">{name}</span>
            <span className="flex items-center gap-1 opacity-85">
                {image && <ImageIcon className="size-3 flex-none" />}
                <span className="truncate" dir="auto">
                    {text}
                </span>
            </span>
        </button>
    );
}

export function MessageRow({
    message,
    tone,
    sender,
    replyName,
    showAvatar,
    showName,
    showMeta,
    first,
    canWrite,
    editTimeLeft,
    maxLength,
    onReply,
    onSaveEdit,
    onDelete,
    onOpenPhoto,
    onOpenOrder,
    onJump,
    reactionChoices,
    onReact,
}: {
    message: ChatMessage;
    tone: BubbleTone;
    sender: ChatPerson | null;
    /** Whose message is being answered, already worded ("You", a name). */
    replyName: string;
    /** The last of a run from one person carries the avatar and the time. */
    showAvatar: boolean;
    /** A conversation being read names who speaks. */
    showName: boolean;
    showMeta: boolean;
    first: boolean;
    canWrite: boolean;
    editTimeLeft: (id: number) => number;
    maxLength: number;
    onReply: () => void;
    onSaveEdit: (body: string) => Promise<void>;
    onDelete: () => void;
    onOpenPhoto: () => void;
    onOpenOrder: (order: ChatOrder) => void;
    onJump: (id: number) => void;
    reactionChoices: string[];
    onReact: (emoji: string) => void;
}) {
    const { t, locale } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [editExpired, setEditExpired] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    const actionsButton = useRef<HTMLButtonElement>(null);
    const restoreFocus = useRef(false);
    const right = tone !== 'theirs';
    const { id, edit_seconds: editSeconds } = message;
    const showEdit =
        canWrite &&
        tone === 'mine' &&
        !message.deleted &&
        Boolean(message.body) &&
        editSeconds > 0 &&
        !editExpired;

    useEffect(() => {
        if (!showEdit) {
            return;
        }

        const timer = window.setTimeout(
            () => setEditExpired(true),
            editTimeLeft(id),
        );

        return () => window.clearTimeout(timer);
    }, [editTimeLeft, id, showEdit]);

    useEffect(() => {
        if (!editing && restoreFocus.current) {
            restoreFocus.current = false;
            (editButton.current ?? actionsButton.current)?.focus();
        }
    }, [editing]);

    const beginEdit = () => {
        if (editTimeLeft(id) === 0) {
            setEditExpired(true);

            return;
        }

        restoreFocus.current = true;
        setEditing(true);
    };

    const copy = () => {
        if (!message.body) {
            return;
        }

        navigator.clipboard
            ?.writeText(message.body)
            .then(() => undefined)
            .catch(() => undefined);
    };

    const canReact = canWrite && message.can_react && !message.deleted;
    const myReaction =
        message.reactions.find((reaction) => reaction.mine)?.emoji ?? null;

    const hasMenu =
        !message.deleted &&
        !editing &&
        (canWrite || Boolean(message.body) || message.can_delete);

    return (
        <div
            id={`message-${message.id}`}
            className={cn(
                'group/message flex max-w-full items-end gap-2',
                right && 'flex-row-reverse',
                first ? 'mt-3' : 'mt-0.5',
            )}
        >
            {tone !== 'mine' && (
                <span className="hidden w-8 flex-none sm:block">
                    {showAvatar && sender && (
                        <PersonAvatar person={sender} size="sm" />
                    )}
                </span>
            )}

            <div
                className={cn(
                    'flex max-w-[82%] min-w-0 flex-col sm:max-w-[min(560px,72%)]',
                    right ? 'items-end' : 'items-start',
                )}
            >
                {showName && first && sender && (
                    <span className="mx-1.5 mb-1 text-xs font-semibold text-muted-foreground">
                        {sender.name}
                    </span>
                )}

                {editing && !message.deleted ? (
                    <EditBox
                        initial={message.body ?? ''}
                        maxLength={maxLength}
                        onCancel={() => setEditing(false)}
                        onSave={(body) =>
                            onSaveEdit(body).then(() => setEditing(false))
                        }
                    />
                ) : message.deleted ? (
                    <div className="flex items-center gap-1.5 rounded-2xl border border-dashed bg-card/60 px-3 py-2 text-sm text-muted-foreground italic">
                        <Ban className="size-3.5 flex-none" aria-hidden />
                        {tone === 'mine'
                            ? t('You deleted this message')
                            : t('This message was deleted')}
                    </div>
                ) : (
                    <div
                        className={cn(
                            'max-w-full rounded-2xl text-sm leading-relaxed',
                            BUBBLE[tone],
                            message.image ? 'p-1' : 'px-3 py-2',
                        )}
                    >
                        {message.reply_to && (
                            <div className={message.image ? 'px-1 pt-1' : ''}>
                                <Quote
                                    tone={tone}
                                    name={replyName}
                                    image={message.reply_to.image}
                                    text={
                                        message.reply_to.deleted
                                            ? t('This message was deleted')
                                            : (message.reply_to.body ??
                                              (message.reply_to.image
                                                  ? t('Photo')
                                                  : ''))
                                    }
                                    onJump={() => onJump(message.reply_to!.id)}
                                />
                            </div>
                        )}

                        {message.image && (
                            <button
                                type="button"
                                onClick={onOpenPhoto}
                                aria-label={t('Open photo')}
                                className="block overflow-hidden rounded-xl bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                                <img
                                    src={message.image.url}
                                    alt=""
                                    loading="lazy"
                                    width={message.image.width ?? undefined}
                                    height={message.image.height ?? undefined}
                                    className="block h-auto max-h-[340px] w-auto max-w-full object-contain sm:max-w-[280px]"
                                />
                            </button>
                        )}

                        {message.body && (
                            <p
                                dir="auto"
                                className={cn(
                                    '[overflow-wrap:anywhere] break-words whitespace-pre-wrap',
                                    message.image && 'px-2 pt-1.5 pb-1',
                                )}
                            >
                                {message.body}
                            </p>
                        )}

                        {message.order && (
                            <OrderCard
                                order={message.order}
                                onOpen={onOpenOrder}
                                className={cn(
                                    (message.body || message.image) && 'mt-2',
                                )}
                            />
                        )}
                    </div>
                )}

                {!message.deleted && !editing && (
                    <ReactionChips
                        reactions={message.reactions}
                        right={right}
                        canReact={canReact}
                        onToggle={onReact}
                    />
                )}

                {(showMeta || message.edited) && !editing && (
                    <span className="mx-1.5 mt-1 flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        {clock(message.created_at, locale)}
                        {message.edited && (
                            <span className="italic">· {t('edited')}</span>
                        )}
                    </span>
                )}
            </div>

            {hasMenu && (
                <div className="mb-5 flex flex-none items-center self-center">
                    {canReact && reactionChoices.length > 0 && (
                        <ReactionPicker
                            choices={reactionChoices}
                            mine={myReaction}
                            align={right ? 'end' : 'start'}
                            onPick={onReact}
                        />
                    )}
                    {canWrite && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('Reply')}
                            title={t('Reply')}
                            onClick={onReply}
                            className="flex-none rounded-full text-muted-foreground opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:hidden"
                        >
                            <CornerUpLeft aria-hidden />
                        </Button>
                    )}
                    {showEdit && (
                        <Button
                            ref={editButton}
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('Edit message')}
                            title={t('Edit message')}
                            onClick={beginEdit}
                            className="rounded-full text-muted-foreground"
                        >
                            <Pencil aria-hidden />
                        </Button>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={actionsButton}
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('Message actions')}
                                className={cn(
                                    'flex-none rounded-full text-muted-foreground opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100',
                                )}
                            >
                                <MoreHorizontal />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align={right ? 'end' : 'start'}
                            className="min-w-44"
                            onCloseAutoFocus={(event: Event) => {
                                if (restoreFocus.current) {
                                    event.preventDefault();
                                }
                            }}
                        >
                            {canWrite && (
                                <DropdownMenuItem onSelect={onReply}>
                                    <CornerUpLeft />
                                    {t('Reply')}
                                </DropdownMenuItem>
                            )}
                            {message.body && (
                                <DropdownMenuItem onSelect={copy}>
                                    <Copy />
                                    {t('Copy text')}
                                </DropdownMenuItem>
                            )}
                            {showEdit && (
                                <DropdownMenuItem onSelect={beginEdit}>
                                    <Pencil />
                                    {t('Edit')}
                                </DropdownMenuItem>
                            )}
                            {message.can_delete && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        variant="destructive"
                                        onSelect={onDelete}
                                    >
                                        <Trash2 />
                                        {t('Delete')}
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            )}
        </div>
    );
}

function EditBox({
    initial,
    maxLength,
    onCancel,
    onSave,
}: {
    initial: string;
    maxLength: number;
    onCancel: () => void;
    onSave: (body: string) => Promise<void>;
}) {
    const { t } = useTranslation();
    const [value, setValue] = useState(initial);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const field = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        const element = field.current;

        if (element) {
            element.focus();
            element.setSelectionRange(
                element.value.length,
                element.value.length,
            );
        }
    }, []);

    const save = () => {
        const body = value.trim();

        if (!body || saving) {
            return;
        }

        if (body === initial) {
            onCancel();

            return;
        }

        setSaving(true);
        setError(null);
        onSave(body).catch((reason: unknown) => {
            setSaving(false);
            setError(
                reason instanceof Error
                    ? reason.message
                    : 'Something went wrong. Try again.',
            );
        });
    };

    return (
        <div className="flex w-[min(520px,80vw)] max-w-full flex-col gap-1.5">
            <Textarea
                ref={field}
                value={value}
                maxLength={maxLength}
                readOnly={saving}
                dir="auto"
                aria-label={t('Edit message')}
                aria-invalid={error ? true : undefined}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={(event) => {
                    if (saving || event.nativeEvent.isComposing) {
                        return;
                    }

                    if (event.key === 'Escape') {
                        event.preventDefault();
                        onCancel();
                    } else if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        save();
                    }
                }}
                className="max-h-48 min-h-16 bg-card"
            />
            {error && (
                <p
                    role="alert"
                    className="text-xs font-medium text-destructive-text"
                >
                    {t(error)}
                </p>
            )}
            <div className="flex items-center justify-end gap-2">
                <span className="mr-auto hidden text-xs text-muted-foreground sm:block">
                    {t('Enter to save · Esc to cancel')}
                </span>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={onCancel}
                >
                    {t('Cancel')}
                </Button>
                <Button
                    size="sm"
                    onClick={save}
                    disabled={saving || !value.trim()}
                >
                    {t('Save')}
                </Button>
            </div>
        </div>
    );
}

/** A message on its way, or one that did not leave. */
export function PendingRow({
    item,
    first,
    onRetry,
    onDiscard,
}: {
    item: PendingMessage;
    first: boolean;
    onRetry: () => void;
    onDiscard: () => void;
}) {
    const { t } = useTranslation();
    const failed = item.status === 'failed';

    return (
        <div
            className={cn(
                'flex max-w-full flex-row-reverse items-end gap-2',
                first ? 'mt-3' : 'mt-0.5',
            )}
        >
            <div className="flex max-w-[82%] min-w-0 flex-col items-end sm:max-w-[min(560px,72%)]">
                <div
                    className={cn(
                        'max-w-full rounded-2xl rounded-br-md bg-primary text-sm leading-relaxed text-primary-foreground',
                        item.preview ? 'p-1' : 'px-3 py-2',
                        !failed && 'opacity-70',
                    )}
                >
                    {item.preview && (
                        <img
                            src={item.preview}
                            alt=""
                            className="block max-h-[340px] max-w-full rounded-xl object-contain sm:max-w-[280px]"
                        />
                    )}
                    {item.body && (
                        <p
                            dir="auto"
                            className={cn(
                                '[overflow-wrap:anywhere] break-words whitespace-pre-wrap',
                                item.preview && 'px-2 pt-1.5 pb-1',
                            )}
                        >
                            {item.body}
                        </p>
                    )}
                    {item.order && (
                        <OrderCard
                            order={item.order}
                            className={cn(
                                (item.body || item.preview) && 'mt-2',
                            )}
                        />
                    )}
                </div>

                {failed ? (
                    <span
                        role="alert"
                        className="mx-1.5 mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-xs font-medium text-destructive-text"
                    >
                        <AlertCircle className="size-3.5 flex-none" />
                        {item.error ? t(item.error) : t('Not sent.')}
                        <button
                            type="button"
                            onClick={onRetry}
                            className="font-semibold underline underline-offset-2"
                        >
                            {t('Retry')}
                        </button>
                        <button
                            type="button"
                            onClick={onDiscard}
                            className="font-semibold underline underline-offset-2"
                        >
                            {t('Remove')}
                        </button>
                    </span>
                ) : (
                    <span className="mx-1.5 mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Clock className="size-3" />
                        {t('Sending…')}
                    </span>
                )}
            </div>
        </div>
    );
}
