import {
    AlertCircle,
    CornerUpLeft,
    Image as ImageIcon,
    Package,
    Send,
    Smile,
    X,
} from 'lucide-react';
import {
    useCallback,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
} from 'react';
import type { Ref } from 'react';
import { EmojiPicker } from '@/components/messages/emoji';
import { OrderCard } from '@/components/messages/message-row';
import { Button } from '@/components/ui/button';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { Draft } from '@/hooks/use-messages';
import { useTranslation } from '@/hooks/use-translation';
import { searchOrders, shrinkPhoto } from '@/lib/messages-api';
import type { ChatLimits, ChatMessage, ChatOrder } from '@/types/message';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** What was being typed in each conversation, kept while the page is open. */
const typed = new Map<string, string>();

export type ComposerHandle = {
    /** A photo dropped or pasted elsewhere in the conversation. */
    addPhoto: (file: File) => void;
    focus: () => void;
};

/**
 * Where a message is written: text, one photo, an order, and the message
 * being answered.
 */
export function Composer({
    ref,
    conversationKey,
    limits,
    canLinkOrders,
    replyTo,
    replyName,
    onCancelReply,
    onSend,
}: {
    ref?: Ref<ComposerHandle>;
    conversationKey: string;
    limits: ChatLimits;
    canLinkOrders: boolean;
    replyTo: ChatMessage | null;
    replyName: string;
    onCancelReply: () => void;
    onSend: (draft: Draft) => void;
}) {
    const { t } = useTranslation();
    const [body, setBody] = useState(() => typed.get(conversationKey) ?? '');
    const [photo, setPhoto] = useState<{ file: File; url: string } | null>(
        null,
    );
    const [order, setOrder] = useState<ChatOrder | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [preparing, setPreparing] = useState(false);

    const field = useRef<HTMLTextAreaElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    const photoUrl = useRef<string | null>(null);

    useEffect(
        () => () => {
            if (photoUrl.current) {
                URL.revokeObjectURL(photoUrl.current);
            }
        },
        [],
    );

    const write = (value: string) => {
        setBody(value);

        if (value) {
            typed.set(conversationKey, value);
        } else {
            typed.delete(conversationKey);
        }
    };

    const dropPhoto = useCallback(() => {
        if (photoUrl.current) {
            URL.revokeObjectURL(photoUrl.current);
            photoUrl.current = null;
        }

        setPhoto(null);
    }, []);

    const megabytes = Math.round(limits.imageBytes / 1024 / 1024);

    /** Put an emoji where the cursor is (or in place of the selection). */
    const insertEmoji = (emoji: string) => {
        const input = field.current;
        const start = input?.selectionStart ?? body.length;
        const end = input?.selectionEnd ?? body.length;
        const next = body.slice(0, start) + emoji + body.slice(end);

        if (next.length > limits.length) {
            return;
        }

        write(next);

        const caret = start + emoji.length;
        requestAnimationFrame(() => input?.setSelectionRange(caret, caret));
    };

    const addPhoto = useCallback(
        (file: File) => {
            setError(null);

            if (!PHOTO_TYPES.includes(file.type)) {
                setError(t('Only photos (JPG, PNG, WebP).'));

                return;
            }

            setPreparing(true);

            shrinkPhoto(file, limits.imageSide)
                .then((ready) => {
                    if (ready.size > limits.imageBytes) {
                        setError(
                            t(
                                'This photo is too large. The limit is :size MB.',
                                { size: megabytes },
                            ),
                        );

                        return;
                    }

                    if (photoUrl.current) {
                        URL.revokeObjectURL(photoUrl.current);
                    }

                    const url = URL.createObjectURL(ready);
                    photoUrl.current = url;
                    setPhoto({ file: ready, url });
                })
                .finally(() => setPreparing(false));
        },
        [limits.imageBytes, limits.imageSide, megabytes, t],
    );

    useImperativeHandle(
        ref,
        () => ({ addPhoto, focus: () => field.current?.focus() }),
        [addPhoto],
    );

    const ready =
        !preparing && (body.trim() !== '' || photo !== null || order !== null);

    const submit = () => {
        if (!ready) {
            return;
        }

        onSend({
            body: body.trim(),
            file: photo?.file ?? null,
            order,
            replyTo,
        });

        // The message on its way shows the photo from its own address.
        dropPhoto();
        setOrder(null);
        setError(null);
        write('');
        onCancelReply();
        field.current?.focus();
    };

    return (
        <div className="flex-none border-t bg-card px-3 pt-2.5 pb-3">
            {replyTo && (
                <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
                    <CornerUpLeft className="size-4 flex-none" aria-hidden />
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold">
                            {t('Replying to :name', { name: replyName })}
                        </p>
                        <p className="truncate opacity-80" dir="auto">
                            {replyTo.body ??
                                (replyTo.image
                                    ? t('Photo')
                                    : (replyTo.order?.reference ?? ''))}
                        </p>
                    </div>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={onCancelReply}
                        aria-label={t('Cancel reply')}
                    >
                        <X />
                    </Button>
                </div>
            )}

            {(photo || order || preparing) && (
                <div className="mb-2 flex flex-wrap items-start gap-2">
                    {preparing && (
                        <span className="flex size-[72px] items-center justify-center rounded-lg border bg-muted">
                            <Spinner />
                        </span>
                    )}
                    {photo && !preparing && (
                        <span className="relative">
                            <img
                                src={photo.url}
                                alt={t('Photo to send')}
                                className="size-[72px] rounded-lg border object-cover"
                            />
                            <button
                                type="button"
                                onClick={dropPhoto}
                                aria-label={t('Remove photo')}
                                className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                                <X className="size-3.5" strokeWidth={3} />
                            </button>
                        </span>
                    )}
                    {order && (
                        <span className="relative max-w-full min-w-0 sm:max-w-sm">
                            <OrderCard order={order} />
                            <button
                                type="button"
                                onClick={() => setOrder(null)}
                                aria-label={t('Remove order')}
                                className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                                <X className="size-3.5" strokeWidth={3} />
                            </button>
                        </span>
                    )}
                </div>
            )}

            {error && (
                <p
                    role="alert"
                    className="mb-2 flex items-center gap-1.5 text-xs font-medium text-destructive-text"
                >
                    <AlertCircle className="size-3.5 flex-none" />
                    {error}
                </p>
            )}

            <div className="flex items-end gap-1.5">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon-lg"
                            className="size-10 flex-none rounded-full text-muted-foreground"
                            onClick={() => picker.current?.click()}
                            aria-label={t('Add a photo')}
                        >
                            <ImageIcon className="size-5" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                        {t('Add a photo (one per message, :size MB)', {
                            size: megabytes,
                        })}
                    </TooltipContent>
                </Tooltip>

                {canLinkOrders && (
                    <OrderPicker
                        onPick={(picked) => {
                            setOrder(picked);
                            field.current?.focus();
                        }}
                    />
                )}

                <EmojiPicker
                    onPick={insertEmoji}
                    onClose={() => field.current?.focus()}
                    trigger={
                        <Button
                            variant="ghost"
                            size="icon-lg"
                            className="size-10 flex-none rounded-full text-muted-foreground"
                            aria-label={t('Add an emoji')}
                        >
                            <Smile className="size-5" />
                        </Button>
                    }
                />

                <Textarea
                    ref={field}
                    value={body}
                    rows={1}
                    dir="auto"
                    maxLength={limits.length}
                    placeholder={t('Write a message…')}
                    aria-label={t('Write a message…')}
                    onChange={(event) => write(event.target.value)}
                    onPaste={(event) => {
                        const file = Array.from(event.clipboardData.files).find(
                            (item) => item.type.startsWith('image/'),
                        );

                        if (file) {
                            event.preventDefault();
                            addPhoto(file);
                        }
                    }}
                    onKeyDown={(event) => {
                        // On a phone Enter makes a new line: the button sends.
                        if (
                            event.key !== 'Enter' ||
                            event.shiftKey ||
                            event.nativeEvent.isComposing ||
                            window.matchMedia('(pointer: coarse)').matches
                        ) {
                            return;
                        }

                        event.preventDefault();
                        submit();
                    }}
                    className="max-h-36 min-h-10 flex-1 resize-none rounded-[20px] bg-muted/50 px-4 py-2.5 focus-visible:bg-card"
                />

                <Button
                    size="icon-lg"
                    className="size-10 flex-none rounded-full"
                    disabled={!ready}
                    onClick={submit}
                    aria-label={t('Send')}
                >
                    <Send className="size-[18px]" />
                </Button>
            </div>

            <p className="mt-1.5 hidden px-1 text-[11px] text-muted-foreground [@media(hover:hover)]:block">
                {t('Enter to send · Shift + Enter for a new line')}
            </p>

            <input
                ref={picker}
                type="file"
                accept={PHOTO_TYPES.join(',')}
                hidden
                onChange={(event) => {
                    const file = event.target.files?.[0];

                    if (file) {
                        addPhoto(file);
                    }

                    // The same photo can be chosen again after removing it.
                    event.target.value = '';
                }}
            />
        </div>
    );
}

/**
 * Choose an order to send: the latest ones, or by reference. Confirmation
 * agents are offered their own orders only.
 */
function OrderPicker({ onPick }: { onPick: (order: ChatOrder) => void }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<{
        query: string;
        orders: ChatOrder[];
    } | null>(null);
    const debounced = useDebouncedValue(query.trim(), 250);

    useEffect(() => {
        if (!open) {
            return;
        }

        const controller = new AbortController();

        searchOrders(debounced, controller.signal)
            .then((data) => setFound({ query: debounced, orders: data.orders }))
            .catch(() => undefined);

        return () => controller.abort();
    }, [open, debounced]);

    const loading = found === null || found.query !== debounced;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon-lg"
                            className="size-10 flex-none rounded-full text-muted-foreground"
                            aria-label={t('Send an order')}
                        >
                            <Package className="size-5" />
                        </Button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>{t('Send an order')}</TooltipContent>
            </Tooltip>
            <PopoverContent align="start" side="top" className="w-80 p-0">
                <Command shouldFilter={false}>
                    <CommandInput
                        value={query}
                        onValueChange={setQuery}
                        placeholder={t('Order reference')}
                    />
                    <CommandList>
                        {loading ? (
                            <div className="flex justify-center py-6">
                                <Spinner />
                            </div>
                        ) : (
                            <>
                                <CommandEmpty>
                                    {t('No order found.')}
                                </CommandEmpty>
                                {found.orders.length > 0 && (
                                    <CommandGroup
                                        heading={
                                            debounced
                                                ? t('Orders')
                                                : t('Latest orders')
                                        }
                                    >
                                        {found.orders.map((order) => (
                                            <CommandItem
                                                key={order.id}
                                                value={String(order.id)}
                                                onSelect={() => {
                                                    onPick(order);
                                                    setOpen(false);
                                                    setQuery('');
                                                }}
                                                className="flex-col items-start gap-0"
                                            >
                                                <span className="font-semibold tabular-nums">
                                                    {order.reference}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    {[
                                                        order.customer,
                                                        order.city,
                                                        `${order.total.toFixed(2)} MAD`,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </span>
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                )}
                            </>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
