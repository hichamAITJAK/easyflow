import {
    ChevronLeft,
    ChevronRight,
    Download,
    ImageOff,
    Maximize2,
    X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { KeyboardEvent, TouchEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { ResearchFile } from '@/types/research';

const downloadUrl = (file: ResearchFile) => `${file.url}?download=1`;

/** Left / right swipe on a touch screen: -1, 1 or 0 when it was a tap. */
function useSwipe(onSwipe: (by: number) => void) {
    const start = useRef<number | null>(null);

    return {
        onTouchStart: (e: TouchEvent) => {
            start.current = e.touches[0]?.clientX ?? null;
        },
        onTouchEnd: (e: TouchEvent) => {
            const from = start.current;
            start.current = null;

            if (from === null) {
                return;
            }

            const dx = (e.changedTouches[0]?.clientX ?? from) - from;

            if (Math.abs(dx) >= 50) {
                onSwipe(dx < 0 ? 1 : -1);
            }
        },
    };
}

/**
 * The product's photos: a big picture that opens full screen, arrows,
 * a counter, thumbnails. Arrow keys and swipes move between them.
 */
export function Gallery({
    images,
    title,
    onOpen,
}: {
    images: ResearchFile[];
    title: string;
    onOpen: (index: number) => void;
}) {
    const { t } = useTranslation();
    const [current, setCurrent] = useState(0);
    const index = Math.min(current, Math.max(images.length - 1, 0));
    const main = images[index];
    const go = (by: number) =>
        setCurrent(Math.max(0, Math.min(images.length - 1, index + by)));
    const swipe = useSwipe(go);

    if (!main) {
        return (
            <section
                aria-label={t('Photos')}
                className="flex h-44 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-border bg-muted/60 text-sm text-muted-foreground"
            >
                <ImageOff className="size-8 text-muted-foreground/50" />
                {t('No photos were added')}
            </section>
        );
    }

    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            go(e.key === 'ArrowLeft' ? -1 : 1);
        }
    };

    return (
        <section
            aria-label={t('Photos')}
            onKeyDown={onKeyDown}
            className="overflow-hidden rounded-2xl border border-border bg-card"
        >
            <div
                {...swipe}
                className="group relative flex h-[min(62vh,440px)] items-center justify-center bg-muted lg:h-[460px]"
            >
                <button
                    type="button"
                    onClick={() => onOpen(index)}
                    className="flex size-full cursor-zoom-in items-center justify-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                    aria-label={t('Full screen')}
                >
                    <img
                        src={main.url}
                        alt={`${title} — ${index + 1}`}
                        className="max-h-full max-w-full object-contain"
                    />
                </button>

                {images.length > 1 && (
                    <>
                        <ArrowButton
                            side="left"
                            disabled={index === 0}
                            onClick={() => go(-1)}
                            label={t('Previous photo')}
                        />
                        <ArrowButton
                            side="right"
                            disabled={index === images.length - 1}
                            onClick={() => go(1)}
                            label={t('Next photo')}
                        />
                        <span className="pointer-events-none absolute bottom-3 left-3 flex h-7 items-center rounded-full bg-black/60 px-2.5 text-xs font-bold text-white tabular-nums">
                            {index + 1} / {images.length}
                        </span>
                    </>
                )}

                <div className="absolute top-3 right-3 flex gap-1 rounded-full border border-border bg-background p-1 shadow-md">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="rounded-full"
                        onClick={() => onOpen(index)}
                        aria-label={t('Full screen')}
                        title={t('Full screen')}
                    >
                        <Maximize2 />
                    </Button>
                    <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        className="rounded-full"
                    >
                        <a
                            href={downloadUrl(main)}
                            aria-label={t('Download')}
                            title={t('Download')}
                        >
                            <Download />
                        </a>
                    </Button>
                </div>
            </div>

            {images.length > 1 && (
                <div className="flex gap-2 overflow-x-auto border-t border-border px-3 py-2.5">
                    {images.map((image, i) => (
                        <button
                            key={image.id}
                            type="button"
                            onClick={() => setCurrent(i)}
                            aria-current={i === index}
                            aria-label={`${i + 1} / ${images.length}`}
                            className={cn(
                                'flex-none rounded-xl border-2 p-0 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                                i === index
                                    ? 'border-primary'
                                    : 'border-transparent opacity-75 hover:opacity-100',
                            )}
                        >
                            <img
                                src={image.url}
                                alt=""
                                className="size-16 rounded-[9px] bg-muted object-cover"
                            />
                        </button>
                    ))}
                </div>
            )}
        </section>
    );
}

function ArrowButton({
    side,
    disabled,
    onClick,
    label,
    className,
}: {
    side: 'left' | 'right';
    disabled: boolean;
    onClick: () => void;
    label: string;
    className?: string;
}) {
    const Icon = side === 'left' ? ChevronLeft : ChevronRight;

    return (
        <Button
            type="button"
            variant="secondary"
            size="icon-lg"
            disabled={disabled}
            onClick={onClick}
            aria-label={label}
            className={cn(
                'absolute top-1/2 -translate-y-1/2 rounded-full shadow-md disabled:opacity-0',
                side === 'left' ? 'left-3' : 'right-3',
                className,
            )}
        >
            <Icon />
        </Button>
    );
}

/** Photos full screen, on a dark backdrop, with thumbnails. */
export function Lightbox({
    images,
    index,
    title,
    onIndex,
    onClose,
}: {
    images: ResearchFile[];
    index: number | null;
    title: string;
    onIndex: (index: number) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const current = index === null ? null : images[index];
    const go = (by: number) =>
        index !== null &&
        onIndex(Math.max(0, Math.min(images.length - 1, index + by)));
    const swipe = useSwipe(go);

    return (
        <Dialog
            open={current !== null && current !== undefined}
            onOpenChange={(open: boolean) => !open && onClose()}
        >
            <DialogContent
                showCloseButton={false}
                onKeyDown={(e: KeyboardEvent) => {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        go(e.key === 'ArrowLeft' ? -1 : 1);
                    }
                }}
                className="inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-[#0C0A0B]/95 p-0 text-white ring-0 sm:max-w-none"
            >
                {current && index !== null && (
                    <>
                        <DialogTitle className="sr-only">
                            {current.name || title}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            {index + 1} / {images.length}
                        </DialogDescription>
                        <div className="flex flex-none items-center gap-2 px-3 py-2.5">
                            <span className="min-w-0 flex-1 truncate pl-1.5 font-semibold">
                                {current.name || title}
                            </span>
                            <span className="text-sm text-white/80 tabular-nums">
                                {index + 1} / {images.length}
                            </span>
                            <a
                                href={downloadUrl(current)}
                                aria-label={t('Download')}
                                title={t('Download')}
                                className="flex size-11 items-center justify-center rounded-xl bg-white/10 outline-none hover:bg-white/20 focus-visible:ring-3 focus-visible:ring-white/50"
                            >
                                <Download className="size-5" />
                            </a>
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label={t('Close')}
                                className="flex size-11 items-center justify-center rounded-xl bg-white/10 outline-none hover:bg-white/20 focus-visible:ring-3 focus-visible:ring-white/50"
                            >
                                <X className="size-5" />
                            </button>
                        </div>

                        <div
                            {...swipe}
                            onClick={(e) =>
                                e.target === e.currentTarget && onClose()
                            }
                            className="relative flex min-h-0 flex-1 items-center justify-center sm:px-16"
                        >
                            <img
                                src={current.url}
                                alt={current.name}
                                className="max-h-full max-w-full rounded-md object-contain"
                            />
                            {images.length > 1 && (
                                <>
                                    <ArrowButton
                                        side="left"
                                        disabled={index === 0}
                                        onClick={() => go(-1)}
                                        label={t('Previous photo')}
                                        className="hidden border-0 bg-white/12 text-white shadow-none hover:bg-white/20 sm:inline-flex"
                                    />
                                    <ArrowButton
                                        side="right"
                                        disabled={index === images.length - 1}
                                        onClick={() => go(1)}
                                        label={t('Next photo')}
                                        className="hidden border-0 bg-white/12 text-white shadow-none hover:bg-white/20 sm:inline-flex"
                                    />
                                </>
                            )}
                        </div>

                        {images.length > 1 ? (
                            <div className="flex flex-none justify-center gap-2 overflow-x-auto p-3">
                                {images.map((image, i) => (
                                    <button
                                        key={image.id}
                                        type="button"
                                        onClick={() => onIndex(i)}
                                        aria-current={i === index}
                                        aria-label={`${i + 1} / ${images.length}`}
                                        className={cn(
                                            'flex-none rounded-[10px] border-2 p-0 outline-none focus-visible:ring-3 focus-visible:ring-white/50',
                                            i === index
                                                ? 'border-white'
                                                : 'border-transparent opacity-55 hover:opacity-90',
                                        )}
                                    >
                                        <img
                                            src={image.url}
                                            alt=""
                                            className="size-13 rounded-[7px] object-cover"
                                        />
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="h-4 flex-none" />
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
