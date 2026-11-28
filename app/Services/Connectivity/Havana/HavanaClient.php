<?php

namespace App\Services\Connectivity\Havana;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * HavanaClient — the single entry point for the Havana Express vendor API.
 *
 * Usage:
 *   $client = new HavanaClient(apiKey: '...');
 *   $client->createOrders([[...]]);
 *   $client->getStatuses(['WSL-20260612143015XYZ4']);
 *
 * One credential: the vendor's API key, sent as X-Api-Key.
 *
 * The API has two endpoints and nothing else: create pickup orders, and
 * read their status. There is no cancel, no edit, no label and no cities
 * endpoint (the city list only exists as an export, see
 * database/data/havana-villes-tarifs.csv).
 *
 * Every body carries `success`; errors come back as
 * {"success": false, "error": "...", "errors": [...]} with a 4xx/5xx
 * status. unwrap() trusts `success` and raises a RequestException for
 * anything else, so callers only need one failure path.
 */
class HavanaClient
{
    public const BASE_URL = 'https://havanaexpress.site/api/vendor/v1';

    /** The most tracking codes one status call accepts. */
    public const MAX_CODES_PER_CALL = 100;

    public function __construct(protected string $apiKey) {}

    protected function http(): PendingRequest
    {
        return Http::baseUrl(self::BASE_URL)
            ->withHeaders(['X-Api-Key' => $this->apiKey])
            ->acceptJson()
            ->asJson()
            ->timeout(20)
            ->connectTimeout(5);
    }

    /**
     * Create pickup orders (up to 200). All or nothing: one invalid order
     * and none is created.
     *
     * @param  list<array<string, mixed>>  $orders
     * @return list<array<string, mixed>> One entry per created order: order_id, tracking_code, external_ref, status, city, delivery_fee.
     *
     * @throws RequestException
     */
    public function createOrders(array $orders): array
    {
        $body = $this->unwrap($this->http()->post('/orders', ['orders' => $orders]));

        return array_values(array_filter((array) ($body['orders'] ?? []), 'is_array'));
    }

    /**
     * The current status (and payment) of the given parcels. A code Havana
     * doesn't know is simply absent from the answer.
     *
     * @param  list<string>  $trackingCodes  At most MAX_CODES_PER_CALL.
     * @return list<array<string, mixed>>
     *
     * @throws RequestException
     */
    public function getStatuses(array $trackingCodes): array
    {
        $body = $this->unwrap($this->http()->get('/orders/status', [
            'tracking_code' => implode(',', $trackingCodes),
            'per_page' => 200,
        ]));

        return array_values(array_filter((array) ($body['orders'] ?? []), 'is_array'));
    }

    /**
     * Whether this key is accepted, for connect-time verification. Reads
     * one row of the vendor's own orders: authenticated and read-only.
     *
     * @throws ConnectionException
     */
    public function verifyCredentials(): bool
    {
        try {
            $this->unwrap($this->http()->get('/orders/status', ['per_page' => 1]));

            return true;
        } catch (RequestException) {
            return false;
        }
    }

    /**
     * @return array<string, mixed>
     *
     * @throws RequestException
     */
    protected function unwrap(Response $response): array
    {
        $body = $response->json();

        if (! $response->successful() || ! is_array($body) || ($body['success'] ?? false) !== true) {
            throw new RequestException($response);
        }

        return $body;
    }

    /**
     * The message worth showing the merchant from a failed response: the
     * first validation error when there is one, else Havana's own message.
     */
    public static function errorMessage(Response $response): ?string
    {
        $body = $response->json();

        if (! is_array($body)) {
            return null;
        }

        $first = $body['errors'][0] ?? null;

        if (is_string($first) && $first !== '') {
            return $first;
        }

        $message = $body['error'] ?? null;

        return is_string($message) && $message !== '' ? $message : null;
    }
}
