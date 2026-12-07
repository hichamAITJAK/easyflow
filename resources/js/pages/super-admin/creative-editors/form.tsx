import { Form, Head, Link, router } from '@inertiajs/react';
import { ArrowLeft, IdCard, Wallet } from 'lucide-react';
import { AvatarPanel } from '@/components/agent-form/avatar-panel';
import { FormActionBar } from '@/components/agent-form/form-action-bar';
import { FormSection } from '@/components/agent-form/form-section';
import { IdentityFields } from '@/components/agent-form/identity-fields';
import Heading from '@/components/heading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/hooks/use-translation';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { index as commissionsIndex } from '@/routes/super-admin/creative-commissions';
import { index, store, update } from '@/routes/super-admin/creative-editors';
import type { CreativeEditorSummary } from './index';

type Editor = CreativeEditorSummary & {
    phone: string | null;
    avatar: string | null;
};

/**
 * Adding or editing a creatives editor: the same form a business's Team
 * page had for him (identity, photo, credentials). His pay is on Creative
 * commissions.
 */
export default function SuperAdminCreativeEditorForm({
    editor,
    avatarOptions = [],
}: {
    editor: Editor | null;
    avatarOptions?: string[];
}) {
    const { t } = useTranslation();
    const isEditing = editor !== null;
    const formProps = isEditing ? update.form(editor.id) : store.form();
    const backToList = () => router.get(index());

    return (
        <SuperAdminLayout>
            <Head
                title={
                    isEditing
                        ? t('Edit :name', { name: editor.name })
                        : t('Add creatives editor')
                }
            />

            <div className="mx-auto max-w-5xl space-y-6">
                <div>
                    <Link
                        href={index()}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-4" />
                        {t('Go back to creative editors')}
                    </Link>
                </div>

                <div className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3">
                        <Heading
                            className="mb-0"
                            title={
                                isEditing
                                    ? t('Edit :name', { name: editor.name })
                                    : t('Add creatives editor')
                            }
                            description={
                                isEditing
                                    ? t(
                                          'Update the creatives editor profile and credentials.',
                                      )
                                    : t(
                                          'He makes the videos and statics of your Creatives products. He belongs to no business.',
                                      )
                            }
                        />
                        <Badge variant="outline" className="mt-1 self-start">
                            {t('Creatives Editor')}
                        </Badge>
                    </div>
                    {isEditing && (
                        <Button asChild variant="outline">
                            <Link
                                href={commissionsIndex({
                                    query: { agent_id: editor.id },
                                })}
                            >
                                <Wallet />
                                {t('Commissions & invoices')}
                            </Link>
                        </Button>
                    )}
                </div>

                <div className="overflow-hidden rounded-xl border bg-card">
                    <Form
                        {...formProps}
                        options={{ preserveScroll: true }}
                        className="flex min-h-0 flex-1 flex-col"
                    >
                        {({ processing, errors }) => (
                            <>
                                <div className="flex-1 divide-y px-6 md:px-8">
                                    <FormSection
                                        icon={IdCard}
                                        title={t('General & Profile')}
                                        description={t(
                                            'Identity, contact information, and account credentials.',
                                        )}
                                    >
                                        <div className="grid gap-6 rounded-md border p-5 md:grid-cols-[16rem_1fr]">
                                            <AvatarPanel
                                                avatarUrl={editor?.avatar}
                                                avatarOptions={avatarOptions}
                                            />
                                            <div className="md:border-l md:pl-6">
                                                <IdentityFields
                                                    user={editor}
                                                    isEditing={isEditing}
                                                    errors={errors}
                                                />
                                            </div>
                                        </div>
                                    </FormSection>
                                </div>

                                <FormActionBar
                                    processing={processing}
                                    isEditing={isEditing}
                                    createLabel={t('Add Creatives Editor')}
                                    onCancel={backToList}
                                />
                            </>
                        )}
                    </Form>
                </div>
            </div>
        </SuperAdminLayout>
    );
}
