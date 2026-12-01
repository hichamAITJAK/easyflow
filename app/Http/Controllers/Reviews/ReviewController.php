<?php

namespace App\Http\Controllers\Reviews;

use App\Enums\ReviewKind;
use App\Http\Controllers\Concerns\ScopesAgentAccess;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreReviewRequest;
use App\Models\Order;
use App\Models\Product;
use App\Models\Review;
use App\Models\ReviewFile;
use App\Models\Store;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Customer reviews: the gallery of what happy customers sent, kept against
 * each product as proof and as material for ads.
 *
 * Confirmation agents and admins add and delete; nobody approves. Every
 * query is scoped to the reader's business by the Review model itself.
 */
class ReviewController extends Controller
{
    use ScopesAgentAccess;

    private const PER_PAGE = 24;

    public function index(Request $request): Response
    {
        $user = $request->user();
        $businessId = $user->business_id;

        $filters = [
            'search' => $request->string('search')->trim()->toString() ?: null,
            'kind' => ReviewKind::tryFrom($request->string('kind')->toString())?->value,
            'product_id' => $request->integer('product_id') ?: null,
            'store_id' => $request->integer('store_id') ?: null,
            'date' => in_array($request->string('date')->toString(), ['today', '7', '30', 'month'], true) ? $request->string('date')->toString() : null,
            'by' => $request->integer('by') ?: null,
            'sort' => $request->string('sort')->toString() === 'old' ? 'old' : null,
        ];

        $since = match ($filters['date']) {
            'today' => now()->startOfDay(),
            '7' => now()->subDays(7),
            '30' => now()->subDays(30),
            'month' => now()->startOfMonth(),
            default => null,
        };

        $reviews = Review::query()
            ->with(['product:id,name,thumbnail,store_id', 'product.store:id,name', 'order:id,reference', 'author:id,name,role', 'files'])
            ->when($filters['kind'], fn ($query, $kind) => $query->where('kind', $kind))
            ->when($filters['product_id'], fn ($query, $id) => $query->where('product_id', $id))
            ->when($filters['store_id'], fn ($query, $id) => $query->whereHas('product', fn ($product) => $product->where('store_id', $id)))
            ->when($filters['by'], fn ($query, $id) => $query->where('created_by', $id))
            ->when($since, fn ($query, $date) => $query->where('created_at', '>=', $date))
            ->when($filters['search'], fn ($query, $search) => $query->where(function ($query) use ($search) {
                foreach (['customer_name', 'customer_city', 'text', 'transcript', 'note'] as $column) {
                    $query->orWhere($column, 'like', "%{$search}%");
                }
            }))
            ->orderBy('created_at', $filters['sort'] === 'old' ? 'asc' : 'desc')
            ->orderBy('id', $filters['sort'] === 'old' ? 'asc' : 'desc')
            ->paginate(self::PER_PAGE)
            ->withQueryString()
            ->through(fn (Review $review) => $this->present($review));

        $byKind = Review::query()->selectRaw('kind, count(*) as total')->groupBy('kind')->pluck('total', 'kind');
        $byProduct = Review::query()->selectRaw('product_id, count(*) as total')->groupBy('product_id')->pluck('total', 'product_id');

        // An agent adds reviews to the products of his own stores only;
        // null means no limit (the admin, or an agent with no scope).
        $limited = $this->scopedStoreIds($user) !== null || $this->scopedProductIds($user) !== null;
        $reviewable = $limited ? $this->reviewableProducts($user)->pluck('id')->flip() : null;

        return Inertia::render('reviews/index', [
            'reviews' => $reviews,
            'filters' => array_map(fn ($value) => $value === null ? null : (string) $value, $filters),
            // The kind chips count the whole gallery, whatever is filtered.
            'counts' => [
                'all' => (int) $byKind->sum(),
                ...collect(ReviewKind::cases())->mapWithKeys(fn (ReviewKind $kind) => [$kind->value => (int) ($byKind[$kind->value] ?? 0)])->all(),
            ],
            'products' => Product::where('business_id', $businessId)
                ->with('store:id,name')
                ->orderBy('name')
                ->get(['id', 'name', 'thumbnail', 'store_id'])
                ->map(fn (Product $product) => [
                    'id' => $product->id,
                    'name' => $product->name,
                    'thumbnail' => $product->thumbnail,
                    'store_id' => $product->store_id,
                    'store' => $product->store?->name,
                    'reviews_count' => (int) ($byProduct[$product->id] ?? 0),
                    // Whether the popup offers it to this person.
                    'can_review' => $reviewable === null || isset($reviewable[$product->id]),
                ]),
            'stores' => Store::where('business_id', $businessId)->orderBy('name')->get(['id', 'name']),
            // The popup asks for the store first, then lists its products.
            'reviewStores' => $this->reviewStores($user),
            // Only people who actually saved a review: the filter is "added by".
            'authors' => User::whereIn('id', Review::query()->whereNotNull('created_by')->distinct()->pluck('created_by'))
                ->orderBy('name')
                ->get(['id', 'name']),
            'limits' => $this->limits(),
        ]);
    }

    /**
     * Save a review with its files. Answers in JSON: the popup uploads in
     * the background to show progress, then shows the saved review.
     */
    public function store(StoreReviewRequest $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validated();
        $kind = ReviewKind::from($data['kind']);
        $stored = [];

        $this->refuseProductOutsideScope($user, (int) $data['product_id'], $data['order_id'] ?? null);

        try {
            $review = DB::transaction(function () use ($request, $user, $data, $kind, &$stored) {
                $review = Review::create([
                    'business_id' => $user->business_id,
                    'product_id' => $data['product_id'],
                    'order_id' => $data['order_id'] ?? null,
                    'kind' => $kind,
                    'text' => $kind === ReviewKind::TEXT ? trim($data['text']) : null,
                    'transcript' => $kind === ReviewKind::TEXT ? null : $this->clean($data['transcript'] ?? null),
                    'customer_name' => $this->clean($data['customer_name'] ?? null),
                    'customer_city' => $this->clean($data['customer_city'] ?? null),
                    'source' => $data['source'] ?? 'whatsapp',
                    'note' => $this->clean($data['note'] ?? null),
                    'consent' => (bool) ($data['consent'] ?? false),
                    'created_by' => $user->id,
                ]);

                foreach ($request->file('files', []) as $position => $file) {
                    // A random name: the customer's own file name can carry
                    // their phone number.
                    $extension = strtolower($file->getClientOriginalExtension());
                    $path = $file->storeAs(
                        "reviews/{$user->business_id}",
                        Str::uuid().'.'.$extension,
                        ReviewFile::DISK,
                    );
                    $stored[] = $path;

                    $review->files()->create([
                        'path' => $path,
                        'original_name' => Str::limit($file->getClientOriginalName(), 200, ''),
                        'mime_type' => $file->getMimeType(),
                        'size' => $file->getSize(),
                        'duration' => $kind === ReviewKind::SCREENSHOT ? null : ($data['duration'] ?? null),
                        'position' => $position,
                    ]);
                }

                return $review;
            });
        } catch (\Throwable $exception) {
            // The rows rolled back; do not leave their files behind.
            Storage::disk(ReviewFile::DISK)->delete($stored);

            throw $exception;
        }

        return response()->json([
            'review' => $this->present($review->load(['product:id,name,thumbnail,store_id', 'product.store:id,name', 'order:id,reference', 'author:id,name,role', 'files'])),
        ], 201);
    }

    /**
     * Correct the details of a review. The files and the product stay as
     * saved: to change those, delete the review and add it again.
     */
    public function update(Request $request, Review $review): RedirectResponse
    {
        $isText = $review->kind === ReviewKind::TEXT;

        $data = $request->validate([
            'text' => [$isText ? 'required' : 'prohibited', 'nullable', 'string', 'max:2000'],
            'transcript' => ['nullable', 'string', 'max:2000'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'customer_city' => ['nullable', 'string', 'max:255'],
            'source' => ['required', Rule::in(Review::SOURCES)],
            'note' => ['nullable', 'string', 'max:255'],
            'consent' => ['required', 'boolean'],
        ]);

        $review->update([
            'text' => $isText ? trim($data['text']) : null,
            'transcript' => $isText ? null : $this->clean($data['transcript'] ?? null),
            'customer_name' => $this->clean($data['customer_name'] ?? null),
            'customer_city' => $this->clean($data['customer_city'] ?? null),
            'source' => $data['source'],
            'note' => $this->clean($data['note'] ?? null),
            'consent' => (bool) $data['consent'],
        ]);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Changes saved')]);

        return back();
    }

    /**
     * Delete a review and its files. Cannot be undone.
     */
    public function destroy(Review $review): RedirectResponse
    {
        $paths = $review->files()->pluck('path')->all();

        $review->delete();
        Storage::disk(ReviewFile::DISK)->delete($paths);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Review deleted')]);

        return back();
    }

    /**
     * Serve one file of a review to someone of its business: shown in the
     * page, or saved to their device with ?download=1.
     */
    public function file(Request $request, ReviewFile $reviewFile): BinaryFileResponse
    {
        // Review is scoped to the reader's business: another business's
        // file has no review here, and reads as missing.
        $review = $reviewFile->review;
        abort_if($review === null, 404);

        $disk = Storage::disk(ReviewFile::DISK);
        abort_unless($disk->exists($reviewFile->path), 404);

        $headers = [
            'Content-Type' => $reviewFile->mime_type ?: 'application/octet-stream',
            // Only this person's browser may keep it.
            'Cache-Control' => 'private, max-age=86400',
        ];

        if ($request->boolean('download')) {
            $extension = pathinfo($reviewFile->path, PATHINFO_EXTENSION);

            return response()->download($disk->path($reviewFile->path), "review-{$review->id}-".($reviewFile->position + 1).".{$extension}", $headers);
        }

        return response()->file($disk->path($reviewFile->path), $headers);
    }

    /**
     * The products this person may add a review to. An agent limited to
     * some stores or products gets those, plus the products added by
     * hand: they belong to no store, so they come with every store (the
     * same rule as the order form).
     *
     * @return Builder<Product>
     */
    private function reviewableProducts(User $user): Builder
    {
        $storeIds = $this->scopedStoreIds($user);
        $productIds = $this->scopedProductIds($user);
        $query = Product::query()->where('business_id', $user->business_id);

        if ($storeIds === null && $productIds === null) {
            return $query;
        }

        return $query->where(fn (Builder $query) => $query
            ->whereNull('store_id')
            ->when($storeIds !== null, fn (Builder $query) => $query->orWhereIn('store_id', $storeIds))
            ->when($productIds !== null, fn (Builder $query) => $query->orWhereIn('id', $productIds)));
    }

    /**
     * The stores the popup offers: the agent's own, or all of them.
     *
     * @return Collection<int, Store>
     */
    private function reviewStores(User $user)
    {
        $storeIds = $this->scopedStoreIds($user);
        $productIds = $this->scopedProductIds($user);
        $stores = Store::where('business_id', $user->business_id)->orderBy('name');

        if ($storeIds !== null || $productIds !== null) {
            // An agent given single products sees the stores they are in.
            $fromProducts = $productIds !== null
                ? Product::whereIn('id', $productIds)->whereNotNull('store_id')->pluck('store_id')->all()
                : [];

            $stores->whereIn('id', array_unique([...($storeIds ?? []), ...$fromProducts]));
        }

        return $stores->get(['id', 'name']);
    }

    /**
     * An agent cannot add a review to a product outside his stores,
     * unless it is a product of an order of his own.
     */
    private function refuseProductOutsideScope(User $user, int $productId, mixed $orderId): void
    {
        if (! $this->isScopedAgent($user) || $this->reviewableProducts($user)->whereKey($productId)->exists()) {
            return;
        }

        $order = $orderId ? Order::find($orderId) : null;

        if ($order !== null && $this->canViewOrder($user, $order) && $order->items()->where('product_id', $productId)->exists()) {
            return;
        }

        throw ValidationException::withMessages([
            'product_id' => __('This product is not in one of your stores.'),
        ]);
    }

    /**
     * A review as the pages read it.
     *
     * @return array<string, mixed>
     */
    private function present(Review $review): array
    {
        return [
            'id' => $review->id,
            'kind' => $review->kind->value,
            'product' => [
                'id' => $review->product_id,
                'name' => $review->product?->name ?? '—',
                'thumbnail' => $review->product?->thumbnail,
                'store' => $review->product?->store?->name,
            ],
            'order' => $review->order ? ['id' => $review->order->id, 'reference' => $review->order->reference] : null,
            'text' => $review->text,
            'transcript' => $review->transcript,
            'customer_name' => $review->customer_name,
            'customer_city' => $review->customer_city,
            'source' => $review->source,
            'note' => $review->note,
            'consent' => $review->consent,
            'author' => $review->author ? [
                'id' => $review->author->id,
                'name' => $review->author->name,
                'role' => $review->author->role->value,
            ] : null,
            'created_at' => $review->created_at?->toIso8601String(),
            'files' => $review->files->map(fn (ReviewFile $file) => [
                'id' => $file->id,
                'url' => route('reviews.files.show', $file),
                'name' => $file->original_name,
                'size' => $file->size,
                'duration' => $file->duration,
            ])->values()->all(),
        ];
    }

    /**
     * The limits the popup checks before uploading, so a refused file is
     * refused with the same numbers the server uses.
     *
     * @return array<string, array{extensions: list<string>, maxBytes: int}>
     */
    private function limits(): array
    {
        return collect([ReviewKind::SCREENSHOT, ReviewKind::VOICE, ReviewKind::VIDEO])
            ->mapWithKeys(fn (ReviewKind $kind) => [$kind->value => [
                'extensions' => $kind->extensions(),
                'maxBytes' => $kind->maxKilobytes() * 1024,
            ]])
            ->all();
    }

    private function clean(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
