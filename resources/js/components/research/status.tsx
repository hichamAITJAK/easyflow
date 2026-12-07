import { router } from '@inertiajs/react';
import {
    Check,
    CircleAlert,
    Play,
    RotateCcw,
    Store,
    Tag,
    Truck,
    X,
} from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { NOT_FOUND_REASONS, STATUS_META } from '@/components/research/ui';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    InputGroup,
    InputGroupAddon,
    InputGroupInput,
    InputGroupText,
} from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import { status as statusRoute } from '@/routes/research';
import type {
    ResearchNotFoundReason,
    ResearchResult,
    ResearchStatus,
    ResearchTask,
} from '@/types/research';

export const isFinished = (status: ResearchStatus) =>
    status === 'done' || status === 'not_found';

const isUrl = (value: string) => /^https?:\/\/\S+\.\S+/i.test(value.trim());

const hostOf = (value: string) => {
    try {
        return new URL(value).hostname.replace(/^www\./, '');
    } catch {
        return value;
    }
};

type Payload = {
    status: ResearchStatus;
    price?: string;
    supplier?: string;
    delivery_days?: string;
    note?: string;
    tick_all?: boolean;
    reason?: ResearchNotFoundReason;
    details?: string;
};

/**
 * Moving a card: start, mark as found (with what was found), not found
 * (with why), reopen. One hook so the header, the stepper and the phone
 * bar share the dialogs and the busy state.
 */
export function useStatusFlow(task: ResearchTask) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const [dialog, setDialog] = useState<'found' | 'not_found' | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const send = (payload: Payload, onDone?: () => void) => {
        const reopening =
            isFinished(task.status) && !isFinished(payload.status);

        router.put(statusRoute(task.id).url, payload, {
            preserveScroll: true,
            only: ['task'],
            onStart: () => setBusy(true),
            onFinish: () => setBusy(false),
            onError: (e) => setErrors(e),
            onSuccess: () => {
                setErrors({});
                onDone?.();
                toast.success(
                    reopening
                        ? t('Research reopened')
                        : t('Moved to :status', {
                              status: t(STATUS_META[payload.status].label),
                          }),
                );
            },
        });
    };

    /** Where a step or a button leads: some moves ask first. */
    const go = (status: ResearchStatus) => {
        if (status === task.status || busy) {
            return;
        }

        if (status === 'done') {
            setErrors({});
            setDialog('found');
        } else if (status === 'not_found') {
            setErrors({});
            setDialog('not_found');
        } else {
            send({ status });
        }
    };

    return { busy, dialog, setDialog, errors, send, go };
}

export type StatusFlow = ReturnType<typeof useStatusFlow>;

/** The buttons for what comes next, in the header and the phone bar. */
export function StatusActions({
    task,
    flow,
    className,
}: {
    task: ResearchTask;
    flow: StatusFlow;
    className?: string;
}) {
    const { t } = useTranslation();
    const size = 'h-11 px-4 text-sm';

    if (isFinished(task.status)) {
        return (
            <Button
                variant="outline"
                className={cn(size, 'flex-1 lg:flex-none', className)}
                disabled={flow.busy}
                onClick={() => flow.go('in_progress')}
            >
                {flow.busy ? <Spinner /> : <RotateCcw />}
                {t('Reopen')}
            </Button>
        );
    }

    return (
        <>
            <Button
                variant="outline"
                className={cn(
                    size,
                    'border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive',
                    className,
                )}
                disabled={flow.busy}
                onClick={() => flow.go('not_found')}
            >
                <X />
                {t('Not found')}
            </Button>
            {task.status === 'todo' ? (
                <Button
                    className={cn(size, 'flex-1 lg:flex-none', className)}
                    disabled={flow.busy}
                    onClick={() => flow.go('in_progress')}
                >
                    {flow.busy ? <Spinner /> : <Play />}
                    {t('Start research')}
                </Button>
            ) : (
                <Button
                    className={cn(
                        size,
                        'flex-1 bg-success text-success-foreground hover:bg-success/85 lg:flex-none',
                        className,
                    )}
                    disabled={flow.busy}
                    onClick={() => flow.go('done')}
                >
                    <Check className="stroke-[2.5]" />
                    {t('Mark as found')}
                </Button>
            )}
        </>
    );
}

/**
 * To do → In progress → Found (or Not found). A past or next step can be
 * clicked to move there; Not found only from its button, as it needs a
 * reason.
 */
export function StatusStepper({
    task,
    flow,
}: {
    task: ResearchTask;
    flow: StatusFlow;
}) {
    const { t } = useTranslation();
    const order: ResearchStatus[] = [
        'todo',
        'in_progress',
        task.status === 'not_found' ? 'not_found' : 'done',
    ];
    const current = order.indexOf(task.status);
    const done = task.items.filter((item) => item.done).length;
    const total = task.items.length;

    return (
        <div
            role="group"
            aria-label={t('Status')}
            className="flex flex-wrap items-center gap-y-2 border-t border-border bg-muted/40 px-2.5 py-2 lg:px-3.5 lg:py-2.5"
        >
            {order.map((step, i) => {
                const past = i < current;
                const isCurrent = i === current;
                const tone =
                    step === 'done' ? 'ok' : step === 'not_found' ? 'bad' : '';

                return (
                    <div key={step} className="contents">
                        {i > 0 && (
                            <span
                                className={cn(
                                    'h-0.5 min-w-1.5 flex-1 lg:max-w-10 lg:min-w-2.5',
                                    i <= current ? 'bg-primary' : 'bg-border',
                                )}
                            />
                        )}
                        <button
                            type="button"
                            aria-current={isCurrent ? 'step' : undefined}
                            disabled={
                                isCurrent || step === 'not_found' || flow.busy
                            }
                            onClick={() => flow.go(step)}
                            className={cn(
                                'flex h-9 items-center gap-1.5 rounded-full pr-2 pl-0.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:bg-muted lg:h-10 lg:gap-2 lg:pr-3.5 lg:pl-1.5 lg:text-sm',
                                past && 'text-foreground/80',
                                isCurrent &&
                                    (tone === 'ok'
                                        ? 'bg-success/12 font-bold text-success-text'
                                        : tone === 'bad'
                                          ? 'bg-destructive/10 font-bold text-destructive'
                                          : 'bg-primary/10 font-bold text-primary'),
                            )}
                        >
                            <span
                                className={cn(
                                    'flex size-6 flex-none items-center justify-center rounded-full border-2 border-border bg-background text-xs font-bold text-muted-foreground/70 lg:size-[26px]',
                                    past &&
                                        'border-primary bg-primary text-primary-foreground',
                                    isCurrent &&
                                        (tone === 'ok'
                                            ? 'border-success bg-success text-success-foreground'
                                            : tone === 'bad'
                                              ? 'border-destructive bg-destructive text-white'
                                              : 'border-primary text-primary'),
                                )}
                            >
                                {past || (isCurrent && tone === 'ok') ? (
                                    <Check className="size-3.5 stroke-3" />
                                ) : isCurrent && tone === 'bad' ? (
                                    <X className="size-3.5 stroke-3" />
                                ) : (
                                    i + 1
                                )}
                            </span>
                            {t(STATUS_META[step].label)}
                        </button>
                    </div>
                );
            })}

            {total > 0 && (
                <div
                    className={cn(
                        'flex w-full items-center gap-2.5 px-1.5 pt-1 text-[13px] font-semibold text-muted-foreground lg:ml-auto lg:w-auto lg:pt-0',
                        done === total && 'text-success-text',
                    )}
                >
                    <span>
                        {done === total
                            ? t('All steps done')
                            : t(':done of :total steps done', {
                                  done,
                                  total,
                              })}
                    </span>
                    <ProgressBar
                        value={done / total}
                        className="flex-1 lg:w-30 lg:flex-none"
                    />
                </div>
            )}
        </div>
    );
}

export function ProgressBar({
    value,
    className,
}: {
    value: number;
    className?: string;
}) {
    const full = value >= 1;

    return (
        <div
            className={cn(
                'h-1.5 overflow-hidden rounded-full bg-muted',
                className,
            )}
        >
            <div
                className={cn(
                    'h-full rounded-full transition-[width] duration-300',
                    full ? 'bg-success' : 'bg-primary',
                )}
                style={{ width: `${Math.round(value * 100)}%` }}
            />
        </div>
    );
}

/** The facts of a found product: price, supplier, delivery. */
export function ResultFacts({
    result,
    compact = false,
}: {
    result: ResearchResult;
    compact?: boolean;
}) {
    const { t } = useTranslation();
    const facts = [];
    const icon = 'size-3.5';

    if (result.price !== null && result.price !== undefined) {
        facts.push(
            <span key="price" className="inline-flex items-center gap-1.5">
                {!compact && <Tag className={icon} />}
                <b className="font-bold">
                    {t(':price MAD / unit', { price: String(result.price) })}
                </b>
            </span>,
        );
    }

    if (result.supplier) {
        facts.push(
            <span
                key="supplier"
                className="inline-flex min-w-0 items-center gap-1.5"
            >
                <Store className={cn(icon, 'flex-none')} />
                {isUrl(result.supplier) && !compact ? (
                    <a
                        href={result.supplier}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate underline underline-offset-2"
                    >
                        {hostOf(result.supplier)}
                    </a>
                ) : (
                    <span className="truncate">
                        {isUrl(result.supplier)
                            ? hostOf(result.supplier)
                            : result.supplier}
                    </span>
                )}
            </span>,
        );
    }

    if (result.delivery_days !== null && result.delivery_days !== undefined) {
        facts.push(
            <span key="delivery" className="inline-flex items-center gap-1.5">
                <Truck className={icon} />
                {t(':count days delivery', {
                    count: result.delivery_days,
                })}
            </span>,
        );
    }

    if (facts.length === 0) {
        return null;
    }

    return (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-foreground">
            {facts}
        </div>
    );
}

/** What came out of the research, under the header. */
export function OutcomeBox({
    task,
    finder,
}: {
    task: ResearchTask;
    /** "Yassine R. · 14:44", who closed it and when. */
    finder: string | null;
}) {
    const { t } = useTranslation();

    if (task.status === 'done' && task.result) {
        return (
            <div className="mx-3 mb-3.5 flex items-start gap-3 rounded-2xl border border-success/30 bg-success/10 px-3.5 py-3 lg:mx-5 lg:mb-4.5">
                <span className="flex size-9 flex-none items-center justify-center rounded-[10px] bg-background text-success-text">
                    <Check className="size-5 stroke-[2.5]" />
                </span>
                <div className="min-w-0">
                    <p className="font-bold text-success-text">
                        {finder
                            ? t(':name marked it as found', { name: finder })
                            : t('Found')}
                    </p>
                    <ResultFacts result={task.result} />
                    {task.result.note && (
                        <p
                            dir="auto"
                            className="mt-1 text-sm whitespace-pre-wrap text-foreground"
                        >
                            {task.result.note}
                        </p>
                    )}
                </div>
            </div>
        );
    }

    if (task.status === 'not_found' && task.not_found) {
        const reason = task.not_found.reason;

        return (
            <div className="mx-3 mb-3.5 flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/8 px-3.5 py-3 lg:mx-5 lg:mb-4.5">
                <span className="flex size-9 flex-none items-center justify-center rounded-[10px] bg-background text-destructive">
                    <X className="size-5 stroke-[2.5]" />
                </span>
                <div className="min-w-0">
                    <p className="font-bold text-destructive">
                        {t('Not found')}
                        {reason && ` · ${t(NOT_FOUND_REASONS[reason])}`}
                    </p>
                    {task.not_found.details && (
                        <p
                            dir="auto"
                            className="mt-1 text-sm whitespace-pre-wrap text-foreground"
                        >
                            {task.not_found.details}
                        </p>
                    )}
                </div>
            </div>
        );
    }

    return null;
}

/** Both status dialogs; each mounts fresh when it opens. */
export function StatusDialogs({
    task,
    flow,
    other,
}: {
    task: ResearchTask;
    flow: StatusFlow;
    /** The other person on the card, named in the dialogs. */
    other: string;
}) {
    const close = (open: boolean) => !open && flow.setDialog(null);

    return (
        <>
            <Dialog open={flow.dialog === 'found'} onOpenChange={close}>
                <DialogContent className="sm:max-w-lg">
                    {flow.dialog === 'found' && (
                        <FoundForm task={task} flow={flow} other={other} />
                    )}
                </DialogContent>
            </Dialog>
            <Dialog open={flow.dialog === 'not_found'} onOpenChange={close}>
                <DialogContent className="sm:max-w-lg">
                    {flow.dialog === 'not_found' && (
                        <NotFoundForm flow={flow} other={other} />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

function DialogHead({
    tone,
    title,
    description,
}: {
    tone: 'ok' | 'bad';
    title: string;
    description: string;
}) {
    const Icon = tone === 'ok' ? Check : X;

    return (
        <DialogHeader className="flex-row items-start gap-3 pr-8 text-left">
            <span
                className={cn(
                    'flex size-10 flex-none items-center justify-center rounded-xl',
                    tone === 'ok'
                        ? 'bg-success/12 text-success-text'
                        : 'bg-destructive/10 text-destructive',
                )}
            >
                <Icon className="size-5 stroke-[2.5]" />
            </span>
            <div className="space-y-1">
                <DialogTitle className="text-lg">{title}</DialogTitle>
                <DialogDescription>{description}</DialogDescription>
            </div>
        </DialogHeader>
    );
}

function FieldError({ message }: { message?: string }) {
    return message ? (
        <p role="alert" className="text-xs font-medium text-destructive">
            {message}
        </p>
    ) : null;
}

function FoundForm({
    task,
    flow,
    other,
}: {
    task: ResearchTask;
    flow: StatusFlow;
    other: string;
}) {
    const { t } = useTranslation();
    const left = task.items.filter((item) => !item.done).length;
    const [price, setPrice] = useState('');
    const [delivery, setDelivery] = useState('');
    const [supplier, setSupplier] = useState('');
    const [note, setNote] = useState('');
    const [tickAll, setTickAll] = useState(true);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        flow.send(
            {
                status: 'done',
                price: price.trim().replace(',', '.'),
                delivery_days: delivery.trim(),
                supplier: supplier.trim(),
                note: note.trim(),
                tick_all: left > 0 && tickAll,
            },
            () => flow.setDialog(null),
        );
    };

    return (
        <form onSubmit={submit} className="grid gap-5">
            <DialogHead
                tone="ok"
                title={t('Mark as found')}
                description={t(
                    'Share what you found with :name. Everything is optional.',
                    { name: other },
                )}
            />

            {left > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/12 px-3.5 py-3 text-[13px]">
                    <CircleAlert className="mt-0.5 size-4.5 flex-none text-warning-text" />
                    <div>
                        {t(':count checklist steps are not ticked yet.', {
                            count: left,
                        })}
                        <Label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold">
                            <Checkbox
                                checked={tickAll}
                                onCheckedChange={(checked) =>
                                    setTickAll(checked === true)
                                }
                            />
                            {t('Tick them all now')}
                        </Label>
                    </div>
                </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                    <Label htmlFor="found-price">{t('Price per unit')}</Label>
                    <InputGroup className="h-11">
                        <InputGroupInput
                            id="found-price"
                            inputMode="decimal"
                            placeholder="0"
                            value={price}
                            onChange={(e) => setPrice(e.target.value)}
                            className="tabular-nums"
                        />
                        <InputGroupAddon align="inline-end">
                            <InputGroupText>{t('MAD')}</InputGroupText>
                        </InputGroupAddon>
                    </InputGroup>
                    <FieldError message={flow.errors.price} />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="found-delivery">{t('Delivery time')}</Label>
                    <InputGroup className="h-11">
                        <InputGroupInput
                            id="found-delivery"
                            inputMode="numeric"
                            placeholder="0"
                            value={delivery}
                            onChange={(e) => setDelivery(e.target.value)}
                            className="tabular-nums"
                        />
                        <InputGroupAddon align="inline-end">
                            <InputGroupText>{t('days')}</InputGroupText>
                        </InputGroupAddon>
                    </InputGroup>
                    <FieldError message={flow.errors.delivery_days} />
                </div>
            </div>

            <div className="grid gap-1.5">
                <Label htmlFor="found-supplier">{t('Supplier')}</Label>
                <Input
                    id="found-supplier"
                    dir="auto"
                    className="h-11"
                    placeholder={t('Link or name')}
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                />
                <FieldError message={flow.errors.supplier} />
            </div>

            <div className="grid gap-1.5">
                <Label htmlFor="found-note">
                    {t('Note for :name', { name: other })}
                </Label>
                <Textarea
                    id="found-note"
                    dir="auto"
                    rows={3}
                    placeholder={t(
                        'Quality, colours available, anything useful…',
                    )}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                />
                <FieldError message={flow.errors.note} />
            </div>

            <DialogFooter className="sm:justify-between">
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => flow.setDialog(null)}
                >
                    {t('Cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={flow.busy}
                    className="h-11 bg-success px-4 text-success-foreground hover:bg-success/85"
                >
                    {flow.busy ? (
                        <Spinner />
                    ) : (
                        <Check className="stroke-[2.5]" />
                    )}
                    {t('Mark as found')}
                </Button>
            </DialogFooter>
        </form>
    );
}

function NotFoundForm({ flow, other }: { flow: StatusFlow; other: string }) {
    const { t } = useTranslation();
    const [reason, setReason] = useState<ResearchNotFoundReason | null>(null);
    const [details, setDetails] = useState('');
    const [missing, setMissing] = useState(false);

    const submit = (e: FormEvent) => {
        e.preventDefault();

        if (!reason) {
            setMissing(true);

            return;
        }

        flow.send(
            { status: 'not_found', reason, details: details.trim() },
            () => flow.setDialog(null),
        );
    };

    const reasons = Object.entries(NOT_FOUND_REASONS) as [
        ResearchNotFoundReason,
        string,
    ][];

    return (
        <form onSubmit={submit} className="grid gap-5">
            <DialogHead
                tone="bad"
                title={t('Product not found')}
                description={t('Tell :name why, so the next step is clear.', {
                    name: other,
                })}
            />

            <div className="grid gap-2">
                <p id="nf-reason" className="text-sm font-medium">
                    {t('Reason')} <span className="text-destructive">*</span>
                </p>
                <div
                    role="radiogroup"
                    aria-labelledby="nf-reason"
                    className="flex flex-wrap gap-1.5"
                >
                    {reasons.map(([value, label]) => (
                        <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={reason === value}
                            onClick={() => {
                                setReason(value);
                                setMissing(false);
                            }}
                            className={cn(
                                'h-10 rounded-full border px-3.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                                reason === value
                                    ? 'border-destructive bg-destructive/10 text-destructive'
                                    : missing
                                      ? 'border-destructive/60 hover:bg-muted'
                                      : 'border-border hover:bg-muted',
                            )}
                        >
                            {t(label)}
                        </button>
                    ))}
                </div>
                <FieldError
                    message={
                        missing ? t('Choose a reason') : flow.errors.reason
                    }
                />
            </div>

            <div className="grid gap-1.5">
                <Label htmlFor="nf-details">
                    {t('Details')}{' '}
                    <span className="font-normal text-muted-foreground">
                        · {t('optional')}
                    </span>
                </Label>
                <Textarea
                    id="nf-details"
                    dir="auto"
                    rows={4}
                    placeholder={t('What did you try? Any similar product?')}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                />
                <FieldError message={flow.errors.details} />
            </div>

            <DialogFooter className="sm:justify-between">
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => flow.setDialog(null)}
                >
                    {t('Cancel')}
                </Button>
                <Button
                    type="submit"
                    variant="destructive"
                    disabled={flow.busy}
                    className="h-11 px-4"
                >
                    {flow.busy ? <Spinner /> : <X className="stroke-[2.5]" />}
                    {t('Not found')}
                </Button>
            </DialogFooter>
        </form>
    );
}
