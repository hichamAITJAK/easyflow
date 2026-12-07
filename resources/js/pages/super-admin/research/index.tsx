import { Head, Link, router, usePoll } from '@inertiajs/react';
import { PackageSearch, Plus } from 'lucide-react';
import { useState } from 'react';
import {
    PILL_TABS_COUNT,
    PILL_TABS_LIST,
    PILL_TABS_TRIGGER,
} from '@/components/pill-tabs';
import { ResearchCardView } from '@/components/research/card';
import { TaskFormDialog } from '@/components/research/task-form';
import { Button } from '@/components/ui/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTranslation } from '@/hooks/use-translation';
import ManagerLayout from '@/layouts/manager/layout';
import SuperAdminLayout from '@/layouts/super-admin/layout';
import { cn } from '@/lib/utils';
import { show as fulfilmentShow } from '@/routes/fulfilment-manager/research';
import {
    index as researchIndex,
    show as adminShow,
} from '@/routes/super-admin/research';
import type { ResearchCard, ResearchManager } from '@/types/research';

type Props = {
    /** Set when a fulfilment manager looks at his own cards. */
    scope: 'fulfilment' | null;
    tasks: ResearchCard[];
    managers: ResearchManager[];
    filters: { assignee: number | null };
};

type Column = 'todo' | 'in_progress' | 'finished';

const COLUMNS: { value: Column; label: string }[] = [
    { value: 'todo', label: 'To do' },
    { value: 'in_progress', label: 'In progress' },
    { value: 'finished', label: 'Finished' },
];

const columnOf = (task: ResearchCard): Column =>
    task.status === 'done' || task.status === 'not_found'
        ? 'finished'
        : task.status;

export default function ResearchIndex({
    scope,
    tasks,
    managers,
    filters,
}: Props) {
    const { t } = useTranslation();
    const admin = scope === null;
    const Layout = admin ? SuperAdminLayout : ManagerLayout;
    const [creating, setCreating] = useState(false);

    // The other side's changes show up without a reload.
    usePoll(30_000, { only: ['tasks'] });

    const counts = COLUMNS.reduce(
        (all, column) => ({
            ...all,
            [column.value]: tasks.filter(
                (task) => columnOf(task) === column.value,
            ).length,
        }),
        {} as Record<Column, number>,
    );

    // Open on the first column with something in it.
    const [column, setColumn] = useState<Column>(
        counts.todo > 0 || counts.in_progress === 0 ? 'todo' : 'in_progress',
    );
    const shown = tasks.filter((task) => columnOf(task) === column);

    const filterBy = (value: string) =>
        router.get(
            researchIndex().url,
            value === 'all' ? {} : { assignee: value },
            { preserveState: true, preserveScroll: true, replace: true },
        );

    return (
        <Layout fullWidth>
            <Head title={t('Product research')} />

            <div className="space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-semibold tracking-tight">
                            {t('Product research')}
                        </h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {admin
                                ? t(
                                      'Products to find for a test or a sample, given to your fulfilment managers.',
                                  )
                                : t(
                                      'Products the platform asked you to find, for a test or a sample.',
                                  )}
                        </p>
                    </div>
                    {admin && (
                        <Button onClick={() => setCreating(true)}>
                            <Plus />
                            {t('New research')}
                        </Button>
                    )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Tabs
                        value={column}
                        onValueChange={(value: string) =>
                            setColumn(value as Column)
                        }
                    >
                        <TabsList className={PILL_TABS_LIST}>
                            {COLUMNS.map((item) => (
                                <TabsTrigger
                                    key={item.value}
                                    value={item.value}
                                    className={PILL_TABS_TRIGGER}
                                >
                                    <span>{t(item.label)}</span>
                                    <span className={PILL_TABS_COUNT}>
                                        {counts[item.value]}
                                    </span>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>

                    {admin && managers.length > 1 && (
                        <Select
                            value={
                                filters.assignee
                                    ? String(filters.assignee)
                                    : 'all'
                            }
                            onValueChange={filterBy}
                        >
                            <SelectTrigger
                                className="w-full sm:w-56"
                                aria-label={t('Fulfilment manager')}
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    {t('All fulfilment managers')}
                                </SelectItem>
                                {managers.map((manager) => (
                                    <SelectItem
                                        key={manager.id}
                                        value={String(manager.id)}
                                    >
                                        {manager.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                </div>

                {shown.length > 0 ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                        {shown.map((task) => (
                            <TaskCard key={task.id} task={task} admin={admin} />
                        ))}
                    </div>
                ) : (
                    <Empty className="min-h-[280px] border border-dashed border-border bg-card">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <PackageSearch />
                            </EmptyMedia>
                            <EmptyTitle>
                                {tasks.length === 0
                                    ? admin
                                        ? t('No research yet')
                                        : t('Nothing to find for now')
                                    : t('Nothing here')}
                            </EmptyTitle>
                            <EmptyDescription>
                                {tasks.length === 0
                                    ? admin
                                        ? t(
                                              'Create a card with the product, its pictures and links, and pick who looks for it.',
                                          )
                                        : t(
                                              'When the platform asks you to find a product, it shows up here.',
                                          )
                                    : t('No card in this column.')}
                            </EmptyDescription>
                        </EmptyHeader>
                        {admin && tasks.length === 0 && (
                            <EmptyContent>
                                <Button onClick={() => setCreating(true)}>
                                    <Plus />
                                    {t('New research')}
                                </Button>
                            </EmptyContent>
                        )}
                    </Empty>
                )}
            </div>

            {admin && (
                <TaskFormDialog
                    open={creating}
                    onOpenChange={setCreating}
                    managers={managers}
                />
            )}
        </Layout>
    );
}

function TaskCard({ task, admin }: { task: ResearchCard; admin: boolean }) {
    const finished = task.status === 'done' || task.status === 'not_found';

    return (
        <Link
            href={admin ? adminShow(task.id) : fulfilmentShow(task.id)}
            prefetch
            className={cn(
                'group flex rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                finished && 'opacity-80',
            )}
        >
            <ResearchCardView
                showAssignee={admin}
                className="flex-1 transition-[border-color,box-shadow] group-hover:border-primary/40 group-hover:shadow-sm"
                card={{
                    ...task,
                    assignee: task.assignee?.name ?? null,
                }}
            />
        </Link>
    );
}
