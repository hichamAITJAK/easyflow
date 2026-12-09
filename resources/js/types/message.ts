import type { UserRole } from './auth';
import type { OrderConfirmationStatus, OrderDeliveryStatus } from './order';

/** Someone in a conversation, as the page needs them. */
export type ChatPerson = {
    id: number;
    name: string;
    role: UserRole;
    avatar: string | null;
    /**
     * The person's business, named only where one list holds people of
     * several: the account manager's own menu and the super admin's.
     */
    business?: string | null;
    /** False once the account is disabled: nobody can write to them. */
    active: boolean;
};

/** An order as it travels in a conversation. */
export type ChatOrder = {
    id: number;
    reference: string;
    /** Only for someone who could open the order anyway. */
    customer: string | null;
    city: string | null;
    total: number;
    confirmation_status: OrderConfirmationStatus | null;
    delivery_status: OrderDeliveryStatus | null;
    can_open: boolean;
};

/** One emoji on a message, with who gave it ("You" for oneself). */
export type ChatReaction = {
    emoji: string;
    count: number;
    mine: boolean;
    names: string[];
};

export type ChatMessage = {
    id: number;
    sender_id: number;
    body: string | null;
    deleted: boolean;
    edited: boolean;
    created_at: string;
    image: { url: string; width: number | null; height: number | null } | null;
    order: ChatOrder | null;
    reply_to: {
        id: number;
        sender_id: number;
        deleted: boolean;
        body: string | null;
        image: boolean;
    } | null;
    /** Seconds left to edit, counted by the server when it answered. */
    edit_seconds: number;
    can_delete: boolean;
    can_react: boolean;
    reactions: ChatReaction[];
};

export type ChatConversation = {
    id: number;
    /** False for a conversation of the team being read by its admin. */
    mine: boolean;
    other: ChatPerson | null;
    /** Both people, for a conversation being read. */
    people: ChatPerson[];
    unread: number;
    last_message_at: string | null;
    preview: {
        sender_id: number;
        deleted: boolean;
        body: string | null;
        image: boolean;
        order: string | null;
    } | null;
};

export type ChatLimits = {
    imageBytes: number;
    imageSide: number;
    length: number;
    keepDays: number;
    editMinutes: number;
};

export type ChatThread = {
    conversation: ChatConversation | null;
    other: ChatPerson | null;
    messages: ChatMessage[];
    has_more: boolean;
    first_unread_id: number | null;
    can_write: boolean;
    can_link_orders: boolean;
    unread?: number;
    now: string;
};

export type ChatFeed = {
    conversations: ChatConversation[];
    thread: { conversation_id: number; messages: ChatMessage[] } | null;
    unread: number;
    now: string;
};

/** Which conversation is open: one's own (by person) or one being read. */
export type ChatTarget =
    { kind: 'user'; id: number } | { kind: 'conversation'; id: number };

/** A message written here and not yet confirmed by the server. */
export type PendingMessage = {
    key: string;
    body: string;
    /** The photo as sent, and a local address to show it meanwhile. */
    file: File | null;
    preview: string | null;
    order: ChatOrder | null;
    replyTo: ChatMessage | null;
    status: 'sending' | 'failed';
    error: string | null;
    created_at: string;
};
