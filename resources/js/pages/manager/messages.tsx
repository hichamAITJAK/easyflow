import { MessagesBoard } from '@/components/messages/messages-board';
import type { MessagesBoardProps } from '@/components/messages/messages-board';
import ManagerLayout from '@/layouts/manager/layout';

/**
 * The account manager's own Messages: his conversations of every
 * business he looks after, and with the super admin, in one list.
 */
export default function ManagerMessages(props: MessagesBoardProps) {
    return (
        <ManagerLayout flush>
            <MessagesBoard {...props} />
        </ManagerLayout>
    );
}
