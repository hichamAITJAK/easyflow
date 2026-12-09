<?php

namespace App\Services\Connectivity\Olivraison;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * OlivraisonClient — the single entry point for the Olivraison partner API.
 *
 * Usage:
 *   $client = new OlivraisonClient(apiKey: 'api-...', secretKey: '...');
 *   $client->createPackage([...]);
 *   $client->getPackage('OLV123456');
 *
 * Two credentials, exchanged at POST /auth/login for a JWT that lasts 7
 * days. The token is cached per API key for a little less than that, and
 * fetched again once when a call answers 401 (a token revoked early, or a
 * key regenerated in the Olivraison dashboard).
 *
 * Errors come back as {"code": "001", "description": "..."} with a 4xx/5xx
 * status. The API allows 5 requests a second per client: a 429 is retried
 * after a short pause before it counts as a failure.
 *
 * Docs: https://partners.olivraison.com/docs
 */
class OlivraisonClient
{
    public const BASE_URL = 'https://partners.olivraison.com';

    /** The token lasts 7 days; it is renewed a day early. */
    private const TOKEN_TTL_SECONDS = 6 * 24 * 3600;

    public function __construct(
        protected string $apiKey,
        protected string $secretKey,
    ) {}

    protected function http(): PendingRequest
    {
        return Http::baseUrl(self::BASE_URL)
            ->acceptJson()
            ->asJson()
            ->timeout(20)
            ->connectTimeout(5)
            ->retry(2, 1000, fn ($exception) => $exception instanceof RequestException
                && $exception->response->status() === 429, throw: false);
    }

    /**
     * Exchange the key pair for a fresh JWT.
     *
     * @throws RequestException|ConnectionException
     */
    public function login(): string
    {
        $response = $this->http()->post('/auth/login', [
            'apiKey' => $this->apiKey,
            'secretKey' => $this->secretKey,
        ])->throw();

        $token = $response->json('token');

        if (! is_string($token) || $token === '') {
            throw new RequestException($response);
        }

        return $token;
    }

    /**
     * Create a package, already CONFIRMED (ready to be put in a pickup).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed> trackingID, status, partnerTrackingID, warehouse…
     *
     * @throws RequestException|ConnectionException
     */
    public function createPackage(array $data): array
    {
        return (array) $this->send('post', '/package', $data)->json();
    }

    /**
     * One package with its status, history and fees.
     *
     * @return array<string, mixed>
     *
     * @throws RequestException|ConnectionException 404 when the package isn't this account's.
     */
    public function getPackage(string $trackingId): array
    {
        return (array) $this->send('get', '/package/'.rawurlencode($trackingId))->json();
    }

    /**
     * Every city Olivraison delivers to, with its base price.
     *
     * @return list<array{name?: string, price?: float|int|string}>
     *
     * @throws RequestException|ConnectionException
     */
    public function getCities(): array
    {
        return array_values(array_filter((array) $this->send('get', '/cities')->json(), 'is_array'));
    }

    /**
     * Whether the key pair is accepted, for connect-time verification.
     * Always asks for a new token, so a cached one can't hide a wrong key.
     *
     * @throws ConnectionException
     */
    public function verifyCredentials(): bool
    {
        try {
            Cache::put($this->cacheKey(), $this->login(), self::TOKEN_TTL_SECONDS);

            return true;
        } catch (RequestException) {
            return false;
        }
    }

    /**
     * Send an authenticated call; on a 401 the token is renewed once and
     * the call sent again.
     *
     * @param  array<string, mixed>  $data
     *
     * @throws RequestException|ConnectionException
     */
    protected function send(string $method, string $path, array $data = []): Response
    {
        $response = $this->http()->withToken($this->token())->{$method}($path, $data);

        if ($response->status() === 401) {
            Cache::forget($this->cacheKey());

            $response = $this->http()->withToken($this->token())->{$method}($path, $data);
        }

        return $response->throw();
    }

    /**
     * @throws RequestException|ConnectionException
     */
    protected function token(): string
    {
        return Cache::remember($this->cacheKey(), self::TOKEN_TTL_SECONDS, fn () => $this->login());
    }

    private function cacheKey(): string
    {
        return 'olivraison:token:'.hash('sha256', $this->apiKey."\0".$this->secretKey);
    }

    /**
     * The message worth showing the merchant from a failed response.
     */
    public static function errorMessage(Response $response): ?string
    {
        $message = $response->json('description');

        return is_string($message) && trim($message) !== '' ? trim($message) : null;
    }
}
