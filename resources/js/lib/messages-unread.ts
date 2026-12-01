import { usePage } from '@inertiajs/react';
import { useEffect, useSyncExternalStore } from 'react';
import { unread } from '@/routes/messages';
import type { PageProps } from '@/types';

/**
 * How many messages are waiting, shared between the menu and the Messages
 * page: the page learns the number every few seconds and the menu must
 * not lag behind it.
 */

let count = 0;
const listeners = new Set<() => void>();

export function setMessagesUnread(value: number): void {
    const next = Math.max(0, Math.trunc(value) || 0);

    if (next !== count) {
        count = next;
        listeners.forEach((listener) => listener());
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

export function useMessagesUnread(): number {
    return useSyncExternalStore(
        subscribe,
        () => count,
        () => 0,
    );
}

/** Once a minute is enough away from the Messages page. */
const EVERY = 60_000;

/**
 * Keep the number fresh: from every page visit, then by asking the
 * server while the tab is in front. Does nothing when `enabled` is false
 * (a role with no messages).
 */
export function useMessagesUnreadSync(enabled: boolean): void {
    const shared = usePage<PageProps>().props.messagesUnread;

    useEffect(() => {
        if (enabled && typeof shared === 'number') {
            setMessagesUnread(shared);
        }
    }, [enabled, shared]);

    useEffect(() => {
        if (!enabled) {
            return;
        }

        const ask = () => {
            if (document.visibilityState !== 'visible') {
                return;
            }

            fetch(unread.url(), {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            })
                .then((response) => (response.ok ? response.json() : null))
                .then((data: { unread?: number } | null) => {
                    if (data && typeof data.unread === 'number') {
                        setMessagesUnread(data.unread);
                    }
                })
                .catch(() => undefined);
        };

        const timer = window.setInterval(ask, EVERY);
        document.addEventListener('visibilitychange', ask);

        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', ask);
        };
    }, [enabled]);
}
