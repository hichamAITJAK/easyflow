import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A figure above a table: icon, label, a big value and a caption that says
 * what the number covers. Shared by Cash tracking and the account manager
 * pages so their summary rows read the same.
 */
export function StatFigure({
    label,
    caption,
    value,
    unit,
    icon: Icon,
    tone,
    mono = true,
    action,
}: {
    label: string;
    caption: ReactNode;
    value: string;
    unit?: string;
    icon: LucideIcon;
    tone?: 'destructive' | 'success';
    /** Numbers read in mono; a word (a pay mode) does not. */
    mono?: boolean;
    action?: ReactNode;
}) {
    return (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
            <span
                className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary',
                    tone === 'destructive' &&
                        'bg-destructive/10 text-destructive',
                    tone === 'success' && 'bg-success/10 text-success',
                )}
            >
                <Icon className="size-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{label}</p>
                <p className="mt-1 leading-none">
                    <span
                        className={cn(
                            'text-2xl font-semibold tabular-nums',
                            mono ? 'font-mono' : 'text-xl',
                            tone === 'destructive' && 'text-destructive',
                        )}
                    >
                        {value}
                    </span>
                    {unit && (
                        <span className="ml-1 text-xs text-muted-foreground">
                            {unit}
                        </span>
                    )}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                    {caption}
                </p>
            </div>
            {action && <div className="shrink-0 self-center">{action}</div>}
        </div>
    );
}
