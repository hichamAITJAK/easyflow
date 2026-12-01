import { Check, Image, Mic } from 'lucide-react';
import { AudioPlayer, VideoPlayer } from '@/components/reviews/media-players';
import {
    KIND_ICONS,
    KIND_LABELS,
    formatAgo,
} from '@/components/reviews/review-kind';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';
import type { Review } from '@/types/review';

/** The small label laid over a card's media. */
export function KindBadge({
    kind,
    className,
}: {
    kind: Review['kind'];
    className?: string;
}) {
    const { t } = useTranslation();
    const Icon = KIND_ICONS[kind];

    return (
        <Badge
            variant="outline"
            className={cn('gap-1 bg-card font-semibold shadow-xs', className)}
        >
            <Icon aria-hidden />
            {t(KIND_LABELS[kind])}
        </Badge>
    );
}

export function AdsBadge({ compact = false }: { compact?: boolean }) {
    const { t } = useTranslation();

    return (
        <Badge
            variant="outline"
            title={compact ? t('OK for ads') : undefined}
            className="gap-1 border-0 bg-[#E3F4F1] font-semibold text-[#0C7D6F] shadow-xs dark:bg-[#12332F] dark:text-[#5ED1C0]"
        >
            <Check strokeWidth={3} aria-hidden />
            {compact ? (
                <>
                    <span aria-hidden>{t('Ads')}</span>
                    <span className="sr-only">{t('OK for ads')}</span>
                </>
            ) : (
                t('OK for ads')
            )}
        </Badge>
    );
}

/**
 * One review in the gallery: a preview of what the customer sent, then the
 * product, the customer and when. The whole card opens the review; the
 * players inside it play in place.
 */
export function ReviewCard({
    review,
    onOpen,
}: {
    review: Review;
    onOpen: (review: Review) => void;
}) {
    const { t, locale } = useTranslation();
    const file = review.files[0];

    return (
        <article
            role="button"
            tabIndex={0}
            aria-label={[
                t(KIND_LABELS[review.kind]),
                review.product.name,
                review.customer_name,
            ]
                .filter(Boolean)
                .join(' · ')}
            onClick={() => onOpen(review)}
            onKeyDown={(event) => {
                if (
                    event.target === event.currentTarget &&
                    (event.key === 'Enter' || event.key === ' ')
                ) {
                    event.preventDefault();
                    onOpen(review);
                }
            }}
            className="flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow outline-none hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50"
        >
            <div className="relative h-[280px] overflow-hidden bg-muted">
                {review.kind === 'screenshot' && file && (
                    <>
                        <img
                            src={file.url}
                            alt={t(KIND_LABELS.screenshot)}
                            loading="lazy"
                            className="block size-full object-cover object-top"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/30 to-transparent" />
                        {review.files.length > 1 && (
                            <Badge
                                variant="outline"
                                className="absolute right-2.5 bottom-2.5 gap-1 bg-card font-semibold tabular-nums shadow-xs"
                            >
                                <Image aria-hidden />
                                {review.files.length}
                            </Badge>
                        )}
                    </>
                )}

                {review.kind === 'voice' && file && (
                    <>
                        <div className="flex h-full flex-col items-center justify-center gap-2.5 bg-primary/10 pb-[60px] text-primary">
                            <span className="flex size-16 items-center justify-center rounded-full bg-card">
                                <Mic className="size-7" aria-hidden />
                            </span>
                            <b>{t('Voice message')}</b>
                        </div>
                        <AudioPlayer
                            src={file.url}
                            duration={file.duration}
                            className="absolute inset-x-3 bottom-3"
                        />
                    </>
                )}

                {review.kind === 'video' && file && (
                    <VideoPlayer
                        src={file.url}
                        duration={file.duration}
                        downloadUrl={`${file.url}?download=1`}
                    />
                )}

                {review.kind === 'text' && (
                    <div className="flex h-full flex-col gap-2 bg-primary/10 px-[18px] pt-[18px] pb-3.5">
                        <span
                            aria-hidden
                            className="h-[22px] font-serif text-[40px] leading-none text-primary/40"
                        >
                            “
                        </span>
                        <p
                            dir="auto"
                            className="line-clamp-7 text-[15px] leading-relaxed"
                        >
                            {review.text}
                        </p>
                    </div>
                )}

                <KindBadge
                    kind={review.kind}
                    className="absolute top-2.5 left-2.5"
                />
                {review.consent && (
                    <span className="absolute top-2.5 right-2.5">
                        <AdsBadge compact />
                    </span>
                )}
            </div>

            <div className="flex flex-col gap-2 px-3.5 pt-3 pb-3.5">
                <div className="flex min-w-0 items-center gap-2">
                    <ProductThumb
                        src={review.product.thumbnail}
                        name={review.product.name}
                        className="size-7 rounded-[7px]"
                    />
                    <b className="truncate text-[13px] font-semibold">
                        {review.product.name}
                    </b>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">
                        <span dir="auto">{review.customer_name ?? '—'}</span>
                        {review.customer_city && (
                            <span className="font-normal text-muted-foreground">
                                {' '}
                                · {review.customer_city}
                            </span>
                        )}
                    </span>
                    <span className="flex-none">
                        {formatAgo(review.created_at, locale)}
                    </span>
                </div>
            </div>
        </article>
    );
}

/** A product's picture, or its first letters when it has none. */
export function ProductThumb({
    src,
    name,
    className,
}: {
    src: string | null;
    name: string;
    className?: string;
}) {
    return (
        <Avatar className={cn('flex-none rounded-lg', className)}>
            <AvatarImage
                src={src ?? undefined}
                alt=""
                className="object-cover"
            />
            <AvatarFallback className="rounded-[inherit] bg-primary/10 text-[10px] font-bold text-primary">
                {name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
        </Avatar>
    );
}

export function ReviewCardSkeleton() {
    return (
        <div
            aria-hidden
            className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs"
        >
            <Skeleton className="h-[280px] rounded-none" />
            <div className="flex flex-col gap-2 px-3.5 pt-3 pb-3.5">
                <Skeleton className="h-3.5 w-[70%]" />
                <Skeleton className="h-3 w-[45%]" />
            </div>
        </div>
    );
}
