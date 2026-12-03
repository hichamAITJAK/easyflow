import {
    CHAT_ROLE_LABELS,
    CHAT_ROLE_ORDER,
    PersonAvatar,
    usePersonLine,
} from '@/components/messages/chat-person';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/hooks/use-translation';
import type { ChatPerson } from '@/types/message';

/**
 * Choose who to write to. Choosing opens the conversation with that
 * person, the existing one if they already talk: there is one per pair.
 */
export function NewConversationDialog({
    open,
    onOpenChange,
    contacts,
    talkingTo,
    onPick,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    contacts: ChatPerson[];
    /** Ids of the people already written to. */
    talkingTo: Set<number>;
    onPick: (person: ChatPerson) => void;
}) {
    const { t } = useTranslation();
    const line = usePersonLine();

    const groups = CHAT_ROLE_ORDER.map((role) => ({
        role,
        people: contacts.filter((person) => person.role === role),
    })).filter((group) => group.people.length > 0);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
                <DialogHeader className="border-b px-5 py-4">
                    <DialogTitle>{t('New conversation')}</DialogTitle>
                    <DialogDescription>
                        {t('Who do you want to talk to?')}
                    </DialogDescription>
                </DialogHeader>

                <Command
                    // Match on the name and the role, not on the item's id.
                    filter={(value, search) =>
                        value.toLowerCase().includes(search.toLowerCase())
                            ? 1
                            : 0
                    }
                >
                    <CommandInput placeholder={t('A name or a role')} />
                    <CommandList className="max-h-[min(380px,55vh)]">
                        <CommandEmpty>{t('Nobody found.')}</CommandEmpty>
                        {groups.map((group) => (
                            <CommandGroup
                                key={group.role}
                                heading={t(
                                    CHAT_ROLE_LABELS[group.role] ?? group.role,
                                )}
                            >
                                {group.people.map((person) => (
                                    <CommandItem
                                        key={person.id}
                                        value={`${person.name} ${line(person)} ${person.id}`}
                                        onSelect={() => {
                                            onPick(person);
                                            onOpenChange(false);
                                        }}
                                        className="gap-3 py-2"
                                    >
                                        <PersonAvatar
                                            person={person}
                                            size="sm"
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-medium">
                                                {person.name}
                                            </span>
                                            {(person.city ??
                                                person.business) && (
                                                <span className="block truncate text-xs text-muted-foreground">
                                                    {[
                                                        person.city,
                                                        person.business,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </span>
                                            )}
                                        </span>
                                        {talkingTo.has(person.id) && (
                                            <span className="flex-none text-xs text-muted-foreground">
                                                {t('Already talking')}
                                            </span>
                                        )}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        ))}
                    </CommandList>
                </Command>
            </DialogContent>
        </Dialog>
    );
}
