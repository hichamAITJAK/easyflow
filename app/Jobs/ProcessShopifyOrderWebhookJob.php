<?php

namespace App\Jobs;

use App\DTOs\Shopify\ShopifyOrderDTO;
use App\Models\Product;
use App\Models\Store;
use App\Services\Operations\Orders\OrderSyncService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Creates/updates an Order from a single Shopify order-webhook payload.
 *
 * A webhook can arrive before the store's products have ever been synced
 * (webhook registration and the initial product sync aren't ordered or
 * atomic) — in that case this job kicks off a product sync and releases
 * itself back onto the queue with a delay, so the retry lands with
 * products already in place instead of creating an order with unmatched
 * line items.
 */
class ProcessShopifyOrderWebhookJob implements ShouldQueue
{
    use Queueable;

    /**
     * Bounded retries instead of the queue's default: the first attempts
     * may each be spent waiting on a product sync (the release() below
     * consumes an attempt), so this leaves room for those three waits plus
     * one real retry after a processing failure.
     */
    public int $tries = 5;

    /**
     * How long to wait before retrying once a product sync has been
     * kicked off for the store, and how many times to do so before giving
     * up and processing the order anyway with whatever products exist.
     */
    private const PRODUCT_SYNC_RETRY_DELAY_SECONDS = 300;

    private const MAX_PRODUCT_SYNC_RETRIES = 3;

    /**
     * @return array<int, int> seconds before each retry after a failure
     */
    public function backoff(): array
    {
        return [60, 300];
    }

    /**
     * Retries exhausted: without this the order would silently never make
     * it into EasyFlow — log enough to replay it by hand.
     */
    public function failed(?Throwable $exception): void
    {
        Log::error('Shopify order webhook job permanently failed; the order was not synced.', [
            'store_id' => $this->store->id,
            'external_order_id' => $this->payload['id'] ?? null,
            'exception' => $exception?->getMessage(),
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public function __construct(
        public readonly Store $store,
        public readonly array $payload,
    ) {}

    public function handle(OrderSyncService $orderSync): void
    {
        if (! Product::where('store_id', $this->store->id)->exists()
            && $this->attempts() <= self::MAX_PRODUCT_SYNC_RETRIES) {
            SyncStoreProductsJob::dispatch($this->store);

            $this->release(self::PRODUCT_SYNC_RETRY_DELAY_SECONDS);

            return;
        }

        try {
            $dto = ShopifyOrderDTO::fromWebhook($this->payload);
        } catch (Throwable $e) {
            Log::error('Failed to parse Shopify order webhook payload.', [
                'store_id' => $this->store->id,
                'exception' => $e->getMessage(),
            ]);

            return;
        }

        $orderSync->syncOne($this->store, $dto->toArray());
    }
}
