import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * A price in dirhams: decimal keypad on phones, the unit shown inside the
 * field. Works controlled (value + onChange) or as a plain named input in
 * an Inertia <Form>.
 */
export function PriceInput({
    className,
    ...props
}: React.ComponentProps<typeof Input>) {
    return (
        <div className={cn('relative', className)}>
            <Input
                {...props}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                autoComplete="off"
                className="pr-12 tabular-nums"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                MAD
            </span>
        </div>
    );
}
