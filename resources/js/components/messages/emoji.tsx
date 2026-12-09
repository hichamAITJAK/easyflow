import { Clock, SmilePlus } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { ChatReaction } from '@/types/message';

/**
 * Emojis for the composer, in a few small groups: enough for a team
 * chat, no search needed. The last group is the work itself (parcels,
 * money, calls).
 */
const GROUPS: { key: string; label: string; icon: string; emojis: string[] }[] =
    [
        {
            key: 'smileys',
            label: 'Smileys',
            icon: '😀',
            emojis: [
                '😀',
                '😃',
                '😄',
                '😁',
                '😆',
                '😅',
                '😂',
                '🤣',
                '🙂',
                '😉',
                '😊',
                '😇',
                '🥰',
                '😍',
                '😘',
                '😋',
                '😜',
                '🤗',
                '🤔',
                '🤨',
                '😐',
                '🙄',
                '😏',
                '😬',
                '😌',
                '😴',
                '😷',
                '😎',
                '🤓',
                '😕',
                '😟',
                '😮',
                '😲',
                '😳',
                '🥺',
                '😢',
                '😭',
                '😤',
                '😡',
                '🤯',
                '😱',
                '🥳',
                '🤩',
                '🫡',
            ],
        },
        {
            key: 'gestures',
            label: 'Gestures',
            icon: '👍',
            emojis: [
                '👍',
                '👎',
                '👌',
                '✌️',
                '🤞',
                '🤝',
                '👏',
                '🙌',
                '🙏',
                '💪',
                '👋',
                '🤙',
                '👆',
                '👇',
                '👉',
                '👈',
                '✋',
                '🫶',
                '✍️',
                '👀',
                '🤷',
                '🤦',
                '🙋',
                '🙆',
                '🙅',
            ],
        },
        {
            key: 'symbols',
            label: 'Symbols',
            icon: '❤️',
            emojis: [
                '❤️',
                '🧡',
                '💛',
                '💚',
                '💙',
                '💜',
                '🖤',
                '🤍',
                '💔',
                '💯',
                '✅',
                '❌',
                '⚠️',
                '❗',
                '❓',
                '⭐',
                '🔥',
                '✨',
                '🎉',
                '🎁',
                '🏆',
                '💡',
                '🔔',
                '⏰',
                '⏳',
                '📌',
            ],
        },
        {
            key: 'work',
            label: 'Work',
            icon: '📦',
            emojis: [
                '📦',
                '🚚',
                '🛵',
                '📍',
                '🏠',
                '🏪',
                '🛒',
                '💰',
                '💵',
                '💳',
                '🧾',
                '📞',
                '📱',
                '💬',
                '📧',
                '📝',
                '📋',
                '📊',
                '📈',
                '📉',
                '🗓️',
                '🔄',
                '🔍',
                '🔒',
                '📷',
                '🏷️',
            ],
        },
    ];

const RECENT_KEY = 'messages.recent-emojis';
const RECENT_MAX = 20;

function readRecent(): string[] {
    try {
        const stored = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');

        return Array.isArray(stored)
            ? stored.filter((item) => typeof item === 'string')
            : [];
    } catch {
        return [];
    }
}

function rememberRecent(emoji: string): string[] {
    const next = [
        emoji,
        ...readRecent().filter((item) => item !== emoji),
    ].slice(0, RECENT_MAX);

    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        // Private mode: the list simply is not kept.
    }

    return next;
}

function EmojiGrid({
    emojis,
    onPick,
}: {
    emojis: string[];
    onPick: (emoji: string) => void;
}) {
    return (
        <div className="grid grid-cols-8 gap-0.5">
            {emojis.map((emoji) => (
                <button
                    key={emoji}
                    type="button"
                    onClick={() => onPick(emoji)}
                    className="flex size-8 items-center justify-center rounded-md text-xl leading-none outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                    {emoji}
                </button>
            ))}
        </div>
    );
}

/**
 * The composer's emoji button: a small grid in groups, with the ones used
 * lately first. It stays open, so several can be added in a row.
 */
export function EmojiPicker({
    onPick,
    onClose,
    trigger,
}: {
    onPick: (emoji: string) => void;
    onClose?: () => void;
    trigger: ReactNode;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [recent, setRecent] = useState<string[]>([]);
    const [tab, setTab] = useState('smileys');

    const pick = (emoji: string) => {
        setRecent(rememberRecent(emoji));
        onPick(emoji);
    };

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                if (next) {
                    const stored = readRecent();
                    setRecent(stored);
                    setTab(stored.length > 0 ? 'recent' : 'smileys');
                }

                setOpen(next);
            }}
        >
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>{t('Add an emoji')}</TooltipContent>
            </Tooltip>
            <PopoverContent
                side="top"
                align="start"
                className="w-[296px] p-2"
                onCloseAutoFocus={(event: Event) => {
                    if (onClose) {
                        event.preventDefault();
                        onClose();
                    }
                }}
            >
                <Tabs value={tab} onValueChange={setTab} className="gap-2">
                    <TabsList className="w-full">
                        {recent.length > 0 && (
                            <TabsTrigger
                                value="recent"
                                aria-label={t('Recent')}
                                title={t('Recent')}
                            >
                                <Clock />
                            </TabsTrigger>
                        )}
                        {GROUPS.map((group) => (
                            <TabsTrigger
                                key={group.key}
                                value={group.key}
                                aria-label={t(group.label)}
                                title={t(group.label)}
                                className="text-base"
                            >
                                {group.icon}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    <div className="h-[208px] overflow-y-auto overscroll-contain">
                        {recent.length > 0 && (
                            <TabsContent value="recent">
                                <EmojiGrid emojis={recent} onPick={pick} />
                            </TabsContent>
                        )}
                        {GROUPS.map((group) => (
                            <TabsContent key={group.key} value={group.key}>
                                <EmojiGrid
                                    emojis={group.emojis}
                                    onPick={pick}
                                />
                            </TabsContent>
                        ))}
                    </div>
                </Tabs>
            </PopoverContent>
        </Popover>
    );
}

/**
 * The quick reactions on a message: a small round button that opens the
 * row of allowed emojis. The person's own pick is marked.
 */
export function ReactionPicker({
    choices,
    mine,
    align,
    onPick,
}: {
    choices: string[];
    mine: string | null;
    align: 'start' | 'end';
    onPick: (emoji: string) => void;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('Add a reaction')}
                    title={t('Add a reaction')}
                    className="flex-none rounded-full text-muted-foreground opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                >
                    <SmilePlus aria-hidden />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                side="top"
                align={align}
                className="flex w-auto gap-0.5 rounded-full p-1"
            >
                {choices.map((emoji) => (
                    <button
                        key={emoji}
                        type="button"
                        aria-pressed={mine === emoji}
                        aria-label={t('React with :emoji', { emoji })}
                        onClick={() => {
                            setOpen(false);
                            onPick(emoji);
                        }}
                        className={cn(
                            'flex size-9 items-center justify-center rounded-full text-[22px] leading-none transition-transform duration-150 ease-out outline-none hover:scale-125 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none motion-reduce:hover:scale-100',
                            mine === emoji && 'bg-primary/10',
                        )}
                    >
                        {emoji}
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

/** The reactions under a bubble: emoji, how many, who (on hover). */
export function ReactionChips({
    reactions,
    right,
    canReact,
    onToggle,
}: {
    reactions: ChatReaction[];
    right: boolean;
    canReact: boolean;
    onToggle: (emoji: string) => void;
}) {
    const { t } = useTranslation();

    if (reactions.length === 0) {
        return null;
    }

    return (
        <div
            className={cn(
                'relative z-[1] -mt-1.5 flex flex-wrap gap-1 px-2',
                right ? 'justify-end' : 'justify-start',
            )}
        >
            {reactions.map((reaction) => {
                const who = reaction.names.join(', ');

                return (
                    <button
                        key={reaction.emoji}
                        type="button"
                        disabled={!canReact}
                        aria-pressed={reaction.mine}
                        title={who}
                        aria-label={t(':emoji by :names', {
                            emoji: reaction.emoji,
                            names: who,
                        })}
                        onClick={() => onToggle(reaction.emoji)}
                        className={cn(
                            'flex h-6 items-center gap-1 rounded-full border bg-card px-1.5 text-sm leading-none shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default',
                            reaction.mine
                                ? 'border-primary/40 bg-primary/10'
                                : 'enabled:hover:bg-muted',
                        )}
                    >
                        <span>{reaction.emoji}</span>
                        {reaction.count > 1 && (
                            <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                                {reaction.count}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
