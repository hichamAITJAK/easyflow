<?php

namespace App\Jobs;

use App\Models\Store;
use App\Services\Operations\Products\ProductSyncService;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Syncs a store's products in the background. Dispatched by the order
 * webhook jobs when an order arrives for a store whose products haven't
 * been synced yet, so the order can be retried against a populated
 * products table instead of landing with unmatched line items.
 *
 * ShouldBeUnique: a burst of orders for a store with no products yet would
 * otherwise dispatch one full product sync per webhook — only one sync per
 * store is queued or running at a time, the rest are dropped.
 */
class SyncStoreProductsJob implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    /** Bounded retries with backoff instead of the queue's default. */
    public int $tries = 3;

    /** The uniqueness lock's safety-net expiry, should a worker die mid-sync. */
    public int $uniqueFor = 3600;

    public function __construct(public readonly Store $store) {}

    public function uniqueId(): string
    {
        return (string) $this->store->id;
    }

    /**
     * @return array<int, int> seconds before each retry after a failure
     */
    public function backoff(): array
    {
        return [60, 300];
    }

    public function handle(ProductSyncService $productSync): void
    {
        $productSync->syncStore($this->store);
    }

    /**
     * Retries exhausted: the webhook jobs waiting on this sync will process
     * their orders anyway (with unmatched line items), so leave a trace of
     * why that happened.
     */
    public function failed(?Throwable $exception): void
    {
        Log::error('Product sync job permanently failed.', [
            'store_id' => $this->store->id,
            'exception' => $exception?->getMessage(),
        ]);
    }
}
