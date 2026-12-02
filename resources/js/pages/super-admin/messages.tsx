import { MessagesBoard } from '@/components/messages/messages-board';
import type { MessagesBoardProps } from '@/components/messages/messages-board';
import SuperAdminLayout from '@/layouts/super-admin/layout';

/**
 * The super admin's Messages: his conversations with the account
 * managers and with the admins of the businesses.
 */
export default function SuperAdminMessages(props: MessagesBoardProps) {
    return (
        <SuperAdminLayout flush>
            <MessagesBoard {...props} />
        </SuperAdminLayout>
    );
}
