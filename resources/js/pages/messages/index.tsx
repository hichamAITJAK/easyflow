import { MessagesBoard } from '@/components/messages/messages-board';
import type { MessagesBoardProps } from '@/components/messages/messages-board';
import { dashboard } from '@/routes';
import { index as messagesIndex } from '@/routes/messages';

/** Messages inside a business: its own people, in the business's shell. */
export default function MessagesIndex(props: MessagesBoardProps) {
    return <MessagesBoard {...props} />;
}

MessagesIndex.layout = {
    breadcrumbs: [
        { title: 'Dashboard', href: dashboard() },
        { title: 'Messages', href: messagesIndex() },
    ],
};
