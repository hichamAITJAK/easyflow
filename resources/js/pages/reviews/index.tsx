import { Head, router } from '@inertiajs/react';
import { MessageCircleHeart, Plus, Search, SearchX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    DataTableCard,
    DataTableCardFilters,
    DataTableCardFooter,
} from '@/components/data-table/data-table-card';
import { DataTablePaginationServer } from '@/components/data-table/data-table-pagination-server';
import { DataTableResetFiltersButton } from '@/components/data-table/data-table-reset-filters-button';
import Heading from '@/components/heading';
import {
    PILL_TABS_COUNT,
    PILL_TABS_LIST,
    PILL_TABS_TRIGGER,
} from '@/components/pill-tabs';
import { AddReviewDialog } from '@/components/reviews/add-review-dialog';
import {
    ReviewCard,
    ReviewCardSkeleton,
} from '@/components/reviews/review-card';
import { ReviewDetailsDialog } from '@/components/reviews/review-details-dialog';
import {
    KIND_ICONS,
    KIND_SHORT_LABELS,
    REVIEW_KINDS,
} from '@/components/reviews/review-kind';
import { Button } from '@/components/ui/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useTableFilters } from '@/hooks/use-table-filters';
import { useTranslation } from '@/hooks/use-translation';
import { dashboard } from '@/routes';
import { index as reviewsIndex } from '@/routes/reviews';
import type { Paginated } from '@/types';
import type {
    Review,
    ReviewFilters,
    ReviewKind,
    ReviewLimits,
    ReviewProductOption,
    ReviewStoreOption,
} from '@/types/review';

/** Select cannot hold an empty value: this stands for "no filter". */
const ANY = 'any';
/** The kind tabs' "every kind" entry. */
const ALL_KINDS = 'all';

const FILTER_KEYS: (keyof ReviewFilters)[] = [
    'search',
    'kind',
    'product_id',
    'store_id',
    'date',
    'by',
    'sort',
];

const DATE_OPTIONS = [
    ['today', 'Today'],
    ['7', 'Last 7 days'],
    ['30', 'Last 30 days'],
    ['month', 'This month'],
] as const;

/**
 * The gallery of customer reviews. Cards rather than a table: what a
 * customer sent is something to look at or listen to, and the owner is
 * here to pick the best ones of a product for an ad. Everything around the
 * cards is the app's usual page: heading, pill tabs, a filter card and its
 * pagination footer.
 */
export default function ReviewsIndex({
    reviews,
    filters,
    counts,
    products,
    stores,
    reviewStores,
    authors,
    limits,
}: {
    reviews: Paginated<Review>;
    filters: ReviewFilters;
    /** Reviews of each kind in the whole gallery, whatever is filtered. */
    counts: Record<'all' | ReviewKind, number>;
    products: ReviewProductOption[];
    stores: { id: number; name: string }[];
    /** The stores this person may add a review in: an agent's own. */
    reviewStores: ReviewStoreOption[];
    authors: { id: number; name: string }[];
    limits: ReviewLimits;
}) {
    const { t } = useTranslation();
    const routeUrl = reviewsIndex().url;

    const { draft, updateFilters, resetFilters } = useTableFilters(
        routeUrl,
        filters,
        FILTER_KEYS,
    );

    const [search, setSearch] = useState(filters.search ?? '');
    const debouncedSearch = useDebouncedValue(search, 300);
    const firstSearchRun = useRef(true);

    useEffect(() => {
        if (firstSearchRun.current) {
            firstSearchRun.current = false;

            return;
        }

        updateFilters({ search: debouncedSearch || undefined });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearch]);

    // Skeleton cards while the server answers a new selection, so the old
    // reviews never sit under the new filters.
    const [loading, setLoading] = useState(false);
    useEffect(() => {
        const offStart = router.on('start', (event) => {
            if (
                event.detail.visit.url.pathname === routeUrl &&
                event.detail.visit.method === 'get'
            ) {
                setLoading(true);
            }
        });
        const offFinish = router.on('finish', () => setLoading(false));

        return () => {
            offStart();
            offFinish();
        };
    }, [routeUrl]);

    const [adding, setAdding] = useState(false);
    const [openId, setOpenId] = useState<number | null>(null);

    const filtering = FILTER_KEYS.some(
        (key) => key !== 'sort' && Boolean(draft[key]),
    );

    const reset = () => {
        setSearch('');
        resetFilters();
    };

    const refresh = () =>
        router.reload({ only: ['reviews', 'counts', 'products', 'authors'] });

    const pick = (key: keyof ReviewFilters) => (value: string) =>
        updateFilters({ [key]: value === ANY ? undefined : value });

    const empty = counts.all === 0;

    return (
        <>
            <Head title={t('Reviews')} />

            <div className="space-y-6 p-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <Heading
                        className="mb-0"
                        title={t('Reviews')}
                        description={t(
                            'What happy customers sent, kept as proof and as material for ads.',
                        )}
                    />
                    <Button onClick={() => setAdding(true)}>
                        <Plus />
                        {t('Add review')}
                    </Button>
                </div>

                {empty ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <MessageCircleHeart />
                            </EmptyMedia>
                            <EmptyTitle>{t('No reviews yet')}</EmptyTitle>
                            <EmptyDescription>
                                {t(
                                    'When a customer sends a happy message, a voice note or a video on WhatsApp, save it here so the whole team can find it.',
                                )}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button onClick={() => setAdding(true)}>
                                <Plus />
                                {t('Add the first review')}
                            </Button>
                        </EmptyContent>
                    </Empty>
                ) : (
                    <>
                        <Tabs
                            value={draft.kind ?? ALL_KINDS}
                            onValueChange={(value) =>
                                updateFilters({
                                    kind:
                                        value === ALL_KINDS ? undefined : value,
                                })
                            }
                        >
                            <TabsList className={PILL_TABS_LIST}>
                                <TabsTrigger
                                    value={ALL_KINDS}
                                    className={PILL_TABS_TRIGGER}
                                >
                                    <span>{t('All')}</span>
                                    <span className={PILL_TABS_COUNT}>
                                        {counts.all}
                                    </span>
                                </TabsTrigger>
                                {REVIEW_KINDS.map((kind) => {
                                    const Icon = KIND_ICONS[kind];

                                    return (
                                        <TabsTrigger
                                            key={kind}
                                            value={kind}
                                            className={PILL_TABS_TRIGGER}
                                        >
                                            <Icon className="size-4" />
                                            <span>
                                                {t(KIND_SHORT_LABELS[kind])}
                                            </span>
                                            <span className={PILL_TABS_COUNT}>
                                                {counts[kind]}
                                            </span>
                                        </TabsTrigger>
                                    );
                                })}
                            </TabsList>
                        </Tabs>

                        <DataTableCard>
                            <DataTableCardFilters>
                                <div className="grid w-full gap-1.5 sm:w-72">
                                    <Label htmlFor="reviews-search">
                                        {t('Search')}
                                    </Label>
                                    <div className="relative">
                                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            id="reviews-search"
                                            type="search"
                                            value={search}
                                            onChange={(event) =>
                                                setSearch(event.target.value)
                                            }
                                            placeholder={t(
                                                'A customer or words in a review',
                                            )}
                                            autoComplete="off"
                                            className="pl-9"
                                        />
                                    </div>
                                </div>

                                <FilterSelect
                                    id="reviews-product"
                                    label={t('Product')}
                                    value={draft.product_id}
                                    anyLabel={t('All products')}
                                    options={products.map((product) => [
                                        String(product.id),
                                        product.name,
                                    ])}
                                    onChange={pick('product_id')}
                                />
                                {stores.length > 1 && (
                                    <FilterSelect
                                        id="reviews-store"
                                        label={t('Store')}
                                        value={draft.store_id}
                                        anyLabel={t('All stores')}
                                        options={stores.map((store) => [
                                            String(store.id),
                                            store.name,
                                        ])}
                                        onChange={pick('store_id')}
                                    />
                                )}
                                <FilterSelect
                                    id="reviews-date"
                                    label={t('Date')}
                                    value={draft.date}
                                    anyLabel={t('Any time')}
                                    options={DATE_OPTIONS.map(
                                        ([value, label]) => [value, t(label)],
                                    )}
                                    onChange={pick('date')}
                                />
                                {authors.length > 1 && (
                                    <FilterSelect
                                        id="reviews-author"
                                        label={t('Added by')}
                                        value={draft.by}
                                        anyLabel={t('Anyone')}
                                        options={authors.map((author) => [
                                            String(author.id),
                                            author.name,
                                        ])}
                                        onChange={pick('by')}
                                    />
                                )}
                                <div className="grid gap-1.5">
                                    <Label htmlFor="reviews-sort">
                                        {t('Sort')}
                                    </Label>
                                    <Select
                                        value={draft.sort ?? 'new'}
                                        onValueChange={(value) =>
                                            updateFilters({
                                                sort:
                                                    value === 'old'
                                                        ? 'old'
                                                        : undefined,
                                            })
                                        }
                                    >
                                        <SelectTrigger
                                            id="reviews-sort"
                                            className="w-40"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="new">
                                                {t('Newest first')}
                                            </SelectItem>
                                            <SelectItem value="old">
                                                {t('Oldest first')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                {filtering && (
                                    <DataTableResetFiltersButton
                                        onReset={reset}
                                    />
                                )}
                            </DataTableCardFilters>

                            <div className="p-4" aria-busy={loading}>
                                {!loading && reviews.data.length === 0 ? (
                                    <Empty className="border-none py-10">
                                        <EmptyHeader>
                                            <EmptyMedia variant="icon">
                                                <SearchX />
                                            </EmptyMedia>
                                            <EmptyTitle>
                                                {t(
                                                    'No review matches these filters',
                                                )}
                                            </EmptyTitle>
                                            <EmptyDescription>
                                                {t(
                                                    'Try another product or kind, or clear the filters.',
                                                )}
                                            </EmptyDescription>
                                        </EmptyHeader>
                                        <EmptyContent>
                                            <Button
                                                variant="outline"
                                                onClick={reset}
                                            >
                                                {t('Clear filters')}
                                            </Button>
                                        </EmptyContent>
                                    </Empty>
                                ) : (
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4">
                                        {loading
                                            ? Array.from(
                                                  { length: 8 },
                                                  (_, key) => (
                                                      <ReviewCardSkeleton
                                                          key={key}
                                                      />
                                                  ),
                                              )
                                            : reviews.data.map((review) => (
                                                  <ReviewCard
                                                      key={review.id}
                                                      review={review}
                                                      onOpen={(opened) =>
                                                          setOpenId(opened.id)
                                                      }
                                                  />
                                              ))}
                                    </div>
                                )}
                            </div>

                            <DataTableCardFooter>
                                <DataTablePaginationServer
                                    paginated={reviews}
                                    noun={{ one: 'review', many: 'reviews' }}
                                    className="[&>span]:text-xs"
                                />
                            </DataTableCardFooter>
                        </DataTableCard>
                    </>
                )}
            </div>

            <AddReviewDialog
                open={adding}
                onOpenChange={setAdding}
                products={products}
                stores={reviewStores}
                initialProductId={
                    draft.product_id ? Number(draft.product_id) : null
                }
                limits={limits}
                onSaved={refresh}
                onView={(review) => setOpenId(review.id)}
            />

            <ReviewDetailsDialog
                reviews={reviews.data}
                reviewId={openId}
                onSelect={setOpenId}
                onClose={() => setOpenId(null)}
            />
        </>
    );
}

/** A labelled dropdown filter, built like the ones on the other pages. */
function FilterSelect({
    id,
    label,
    value,
    anyLabel,
    options,
    onChange,
}: {
    id: string;
    label: string;
    value: string | undefined;
    anyLabel: string;
    options: (readonly [string, string])[];
    onChange: (value: string) => void;
}) {
    return (
        <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Select value={value ?? ANY} onValueChange={onChange}>
                <SelectTrigger id={id} className="w-48">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={ANY}>{anyLabel}</SelectItem>
                    {options.map(([optionValue, optionLabel]) => (
                        <SelectItem key={optionValue} value={optionValue}>
                            {optionLabel}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

ReviewsIndex.layout = {
    breadcrumbs: [
        { title: 'Dashboard', href: dashboard() },
        { title: 'Reviews', href: reviewsIndex() },
    ],
};
