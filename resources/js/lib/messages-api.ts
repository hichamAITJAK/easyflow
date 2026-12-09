import { feed, orders, send, thread } from '@/routes/messages';
import {
    deleteMethod as deleteItem,
    edit as editItem,
    react as reactItem,
} from '@/routes/messages/items';
import type {
    ChatConversation,
    ChatFeed,
    ChatMessage,
    ChatOrder,
    ChatTarget,
    ChatThread,
} from '@/types/message';

/**
 * Thin XHR client for team messages.
 *
 * A chat asks for news every few seconds; an Inertia visit each time
 * would remount the page and throw away what the person is typing. Only
 * GET and POST are used: the production host's WAF resets PATCH, PUT and
 * DELETE before they reach PHP (see lib/method-spoofing.ts).
 */

export class MessagesApiError extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message);
        this.name = 'MessagesApiError';
    }
}

/** English keys: the caller translates them. */
export const NO_CONNECTION = 'No connection. Check the network and try again.';
export const SESSION_EXPIRED =
    'Your session expired. Reload the page and sign in again.';
const GENERIC = 'Something went wrong. Try again.';

function csrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/);

    return match ? decodeURIComponent(match[1]) : '';
}

async function call<T>(
    url: string,
    init: { body?: FormData | Record<string, unknown>; signal?: AbortSignal },
): Promise<T> {
    const { body, signal } = init;
    const isForm = body instanceof FormData;
    let response: Response;

    try {
        response = await fetch(url, {
            method: body ? 'POST' : 'GET',
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...(body ? { 'X-XSRF-TOKEN': csrfToken() } : {}),
                // The browser writes the boundary of a form itself.
                ...(body && !isForm
                    ? { 'Content-Type': 'application/json' }
                    : {}),
            },
            credentials: 'same-origin',
            body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
            signal,
        });
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
        }

        throw new MessagesApiError(NO_CONNECTION, 0);
    }

    if (response.ok) {
        return (await response.json()) as T;
    }

    if (response.status === 419 || response.status === 401) {
        throw new MessagesApiError(SESSION_EXPIRED, response.status);
    }

    let message = GENERIC;

    try {
        const parsed = (await response.json()) as {
            message?: string;
            errors?: Record<string, string[]>;
        };
        const first = parsed.errors
            ? Object.values(parsed.errors)[0]?.[0]
            : undefined;
        message = first ?? parsed.message ?? message;
    } catch {
        // An HTML error page from the host: the generic message stands.
    }

    // The host answers 413 itself when a file is larger than it accepts.
    if (response.status === 413) {
        message = 'This photo is too large.';
    }

    throw new MessagesApiError(message, response.status);
}

/**
 * A page outside a business (the account manager's own menu, the super
 * admin's) lists conversations of every business: it says so on each
 * call, and the server answers for all of them.
 */
const wideQuery = (wide: boolean): Record<string, number> =>
    wide ? { wide: 1 } : {};

function targetQuery(target: ChatTarget | null): Record<string, number> {
    if (!target) {
        return {};
    }

    return target.kind === 'user'
        ? { user: target.id }
        : { conversation: target.id };
}

export function fetchThread(
    target: ChatTarget,
    wide: boolean,
    before?: number,
    signal?: AbortSignal,
): Promise<ChatThread> {
    return call<ChatThread>(
        thread.url({
            query: {
                ...targetQuery(target),
                ...wideQuery(wide),
                ...(before ? { before } : {}),
            },
        }),
        { signal },
    );
}

export function fetchFeed(
    params: {
        scope: 'mine' | 'team';
        wide: boolean;
        search: string;
        target: ChatTarget | null;
        after: number;
        since: string | null;
        seen: boolean;
    },
    signal?: AbortSignal,
): Promise<ChatFeed> {
    return call<ChatFeed>(
        feed.url({
            query: {
                scope: params.scope,
                ...wideQuery(params.wide),
                ...(params.search ? { search: params.search } : {}),
                ...targetQuery(params.target),
                ...(params.target ? { after: params.after } : {}),
                ...(params.target && params.since
                    ? { since: params.since }
                    : {}),
                ...(params.target && params.seen ? { seen: 1 } : {}),
            },
        }),
        { signal },
    );
}

export function sendMessage(
    recipientId: number,
    payload: {
        body: string;
        file: File | null;
        orderId: number | null;
        replyToId: number | null;
    },
    wide: boolean,
): Promise<{ message: ChatMessage; conversation: ChatConversation }> {
    const form = new FormData();

    if (payload.body) {
        form.append('body', payload.body);
    }

    if (payload.file) {
        form.append('image', payload.file, payload.file.name);
    }

    if (payload.orderId) {
        form.append('order_id', String(payload.orderId));
    }

    if (payload.replyToId) {
        form.append('reply_to_id', String(payload.replyToId));
    }

    return call(send.url(recipientId, { query: wideQuery(wide) }), {
        body: form,
    });
}

export function editMessage(
    id: number,
    body: string,
    wide: boolean,
): Promise<{ message: ChatMessage }> {
    return call(editItem.url(id, { query: wideQuery(wide) }), {
        body: { body },
    });
}

export function reactToMessage(
    id: number,
    emoji: string,
    wide: boolean,
): Promise<{ message: ChatMessage }> {
    return call(reactItem.url(id, { query: wideQuery(wide) }), {
        body: { emoji },
    });
}

export function deleteMessage(id: number): Promise<{ message: ChatMessage }> {
    return call(deleteItem.url(id), { body: {} });
}

export function searchOrders(
    search: string,
    signal?: AbortSignal,
): Promise<{ orders: ChatOrder[] }> {
    return call(orders.url({ query: search ? { search } : {} }), { signal });
}

/**
 * Shrink a photo in the browser before it is sent: a phone photo is many
 * times larger than a chat needs, and the person may be on mobile data.
 * Returns the file untouched when it is already small, or when the
 * browser cannot do it (the server shrinks it then).
 */
export async function shrinkPhoto(file: File, maxSide: number): Promise<File> {
    try {
        const bitmap = await createImageBitmap(file, {
            imageOrientation: 'from-image',
        });
        const longest = Math.max(bitmap.width, bitmap.height);

        if (longest <= maxSide && file.size <= 1024 * 1024) {
            bitmap.close();

            return file;
        }

        const ratio = Math.min(1, maxSide / longest);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));

        const context = canvas.getContext('2d');

        if (!context) {
            bitmap.close();

            return file;
        }

        // JPEG has no transparency: a see-through PNG gets a white ground.
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.85),
        );

        if (!blob || blob.size >= file.size) {
            return file;
        }

        const name = file.name.replace(/\.[^.]+$/, '') || 'photo';

        return new File([blob], `${name}.jpg`, { type: 'image/jpeg' });
    } catch {
        return file;
    }
}
