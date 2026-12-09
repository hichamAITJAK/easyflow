<?php

namespace App\Services\Operations\Couriers;

use App\DTOs\Olivraison\OlivraisonParcelDTO;
use App\Enums\Courier;
use App\Enums\OrderDeliveryStatus;
use App\Interfaces\DeliveryCourierInterface;
use App\Interfaces\ProvidesTrackingHistory;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Connectivity\Olivraison\OlivraisonClient;
use App\Support\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use RuntimeException;

class OlivraisonService implements DeliveryCourierInterface, ProvidesTrackingHistory
{
    /** Olivraison's limits on the receiver's fields. */
    private const MAX_NAME = 124;

    private const MAX_ADDRESS = 124;

    public function __construct(private readonly ?DeliveryAccount $account = null) {}

    /**
     * Create a package with Olivraison for the given order, shipping to
     * $city.
     *
     * The package is created already CONFIRMED (POST /package), which is
     * what "ready to be collected" means at Olivraison: the merchant then
     * groups it into a pickup from their Olivraison dashboard. The newer
     * POST /package/new leaves it in a draft state that needs a second
     * call to confirm, and a failure between the two would strand a draft.
     *
     * The city goes by name: Olivraison has no city ids, and the name must
     * be one of its own, which the synced city list is.
     *
     * Our order reference goes in partnerTrackingID, not orderId: orderId
     * makes the call idempotent, so an order cancelled at the courier and
     * shipped again would get its old package back.
     *
     * @throws InvalidArgumentException if no city is available.
     * @throws RequestException|ConnectionException
     */
    public function addParcel(Order $order, ?DeleveryCourrierCity $city = null): OlivraisonParcelDTO
    {
        $cityName = $city->name ?? $order->customer_city;

        if (! $cityName) {
            throw new InvalidArgumentException('Olivraison requires a destination city.');
        }

        $created = $this->client()->createPackage(array_filter([
            'price' => (float) $order->total_amount,
            'description' => $this->description($order),
            'comment' => $order->parcel_note ? (string) $order->parcel_note : null,
            'partnerTrackingID' => (string) ($order->reference ?? $order->id),
            'noOpen' => $order->parcel_open === null ? null : ! $order->parcel_open,
            'destination' => [
                'name' => mb_substr(trim((string) $order->customer_name), 0, self::MAX_NAME),
                'phone' => PhoneNumber::format($order->customer_phone) ?? (string) $order->customer_phone,
                'city' => $cityName,
                'streetAddress' => mb_substr(trim((string) $order->customer_address), 0, self::MAX_ADDRESS),
            ],
        ], fn ($value) => $value !== null));

        if (($created['trackingID'] ?? '') === '') {
            throw new RuntimeException('Olivraison accepted the package but returned no tracking ID.');
        }

        return OlivraisonParcelDTO::fromArray($created, $this->details((string) $created['trackingID']));
    }

    /**
     * The new package's details, for its fees. The package already exists
     * at this point, so a failed lookup must not fail the shipment: the
     * fees are then left empty, as for couriers that quote none.
     *
     * @return array<string, mixed>
     */
    private function details(string $trackingId): array
    {
        try {
            return $this->client()->getPackage($trackingId);
        } catch (RequestException|ConnectionException $e) {
            Log::warning('Olivraison fee lookup failed', [
                'delivery_account_id' => $this->account?->id,
                'tracking_id' => $trackingId,
                'error' => $e->getMessage(),
            ]);

            return [];
        }
    }

    /**
     * What the package holds, in one line printed on it (at least 3
     * characters): the nature the agent typed, else the items with their
     * quantities ("2x Robe Longue, 1x Abaya").
     */
    private function description(Order $order): string
    {
        $nature = trim((string) $order->parcel_nature);

        if ($nature === '') {
            $nature = $order->items()->get(['product_name_snapshot', 'quantity'])
                ->map(fn ($item) => "{$item->quantity}x {$item->product_name_snapshot}")
                ->implode(', ');
        }

        if (mb_strlen($nature) < 3) {
            $nature = trim('Colis '.($order->reference ?? $order->id));
        }

        return mb_substr($nature, 0, 500);
    }

    /**
     * Translate an Olivraison status code into our OrderDeliveryStatus.
     *
     * - CREATED, CONFIRMED and PICKUP come before the driver collects the
     *   package: our own AWAITING_PICKUP is set by createShipment(), so
     *   they map to null. ARCHIVED is bookkeeping and says nothing new.
     * - TRANSIT is "out for delivery" (Olivraison only lets the receiver
     *   be changed while a package is TRANSIT, REPORTED or SCHEDULED).
     * - CANCELED is a parcel refused at the door; CUSTOMER_CANCELED and
     *   DELETED are the merchant's own cancellation.
     * - RETURNED stays "returned in transit": on our side a return is only
     *   received once the warehouse scans it.
     *
     * @throws InvalidArgumentException if $status isn't one Olivraison reports.
     */
    public function mapDeliveryStatus(string $status): ?OrderDeliveryStatus
    {
        return match (strtoupper(trim($status))) {
            'CREATED', 'CONFIRMED', 'PICKUP', 'ARCHIVED' => null,
            'PICKEDUP', 'RECIVED', 'RECEIVED', 'INTERESTED' => OrderDeliveryStatus::IN_TRANSIT,
            'TRANSIT' => OrderDeliveryStatus::OUT_FOR_DELIVERY,
            'REPORTED', 'SCHEDULED' => OrderDeliveryStatus::POSTPONED,
            'CITY_CHANGED' => OrderDeliveryStatus::CHANGED,
            'DELIVERED' => OrderDeliveryStatus::DELIVERED,
            'CANCELED', 'CANCELLED' => OrderDeliveryStatus::REFUSED,
            'RETURNED' => OrderDeliveryStatus::RETURNED_IN_TRANSIT,
            'CUSTOMER_CANCELED', 'DELETED' => OrderDeliveryStatus::CANCELLED_AT_COURIER,
            default => throw new InvalidArgumentException("Unknown Olivraison delivery status [{$status}]."),
        };
    }

    /**
     * The package's current status code. Null when Olivraison doesn't know
     * this tracking ID for this account (404), so one unknown parcel never
     * fails the whole poll.
     *
     * @throws RequestException|ConnectionException on a real API failure.
     */
    public function getCurrentStatus(string $trackingNumber): ?string
    {
        $status = $this->find($trackingNumber)['status'] ?? null;

        return is_string($status) && $status !== '' ? $status : null;
    }

    /**
     * The package's steps, oldest first, from its history. A package with
     * no history yet gives its current status as the one step.
     *
     * @return list<array{status: string, happened_at: Carbon|null, payment_state: string|null}>
     *
     * @throws RequestException|ConnectionException on a real API failure.
     */
    public function getTrackingHistory(string $trackingNumber): array
    {
        $package = $this->find($trackingNumber);

        $steps = collect((array) ($package['history'] ?? []))
            ->filter(fn ($entry) => is_array($entry) && is_string($entry['status'] ?? null) && $entry['status'] !== '')
            ->map(fn (array $entry) => [
                'status' => strtoupper(trim($entry['status'])),
                'happened_at' => self::parseTime($entry['updateAt'] ?? null),
                'payment_state' => null,
            ])
            ->sortBy(fn (array $step) => $step['happened_at']?->getTimestamp() ?? 0)
            ->all();

        $steps = array_values($steps);

        if ($steps === [] && is_string($package['status'] ?? null) && $package['status'] !== '') {
            $steps[] = [
                'status' => strtoupper(trim($package['status'])),
                'happened_at' => self::parseTime($package['meta']['updateAt'] ?? null),
                'payment_state' => null,
            ];
        }

        return $steps;
    }

    /**
     * @return array<string, mixed>
     *
     * @throws RequestException|ConnectionException
     */
    private function find(string $trackingNumber): array
    {
        try {
            return $this->client()->getPackage($trackingNumber);
        } catch (RequestException $e) {
            if ($e->response->status() === 404) {
                return [];
            }

            throw $e;
        }
    }

    /**
     * Fetch Olivraison's cities with this account's keys and save them.
     *
     * @throws RuntimeException if the courier isn't seeded.
     * @throws RequestException|ConnectionException
     */
    public function syncCities(): void
    {
        self::upsertCities($this->client()->getCities());
    }

    /**
     * Save the cities from a GET /cities answer, keyed on the name: it is
     * what Olivraison takes on a package, and it has no city ids.
     *
     * @param  list<array<string, mixed>>  $cities
     *
     * @throws RuntimeException if the courier isn't seeded.
     */
    public static function upsertCities(array $cities): int
    {
        $courier = DeliveryCourrier::where('slug', Courier::OLIVRAISON->value)->first()
            ?? throw new RuntimeException('Olivraison courier is not seeded yet');

        $known = DeleveryCourrierCity::where('courrier_id', $courier->id)
            ->pluck('name')
            ->mapWithKeys(fn (string $name) => [mb_strtolower($name) => true])
            ->all();

        $now = now();
        $new = [];
        $count = 0;

        foreach ($cities as $city) {
            $name = trim((string) ($city['name'] ?? ''));

            if ($name === '') {
                continue;
            }

            $count++;
            $key = mb_strtolower($name);

            if (isset($known[$key])) {
                continue;
            }

            $known[$key] = true;
            $new[] = [
                'courrier_id' => $courier->id,
                'name' => $name,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        foreach (array_chunk($new, 500) as $chunk) {
            DeleveryCourrierCity::insert($chunk);
        }

        return $count;
    }

    public static function parseTime(mixed $value): ?Carbon
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->setTimezone(config('app.timezone'));
        } catch (\Throwable) {
            return null;
        }
    }

    private function client(): OlivraisonClient
    {
        $credentials = json_decode((string) $this->account?->api_credentials, true) ?? [];

        return new OlivraisonClient(
            (string) ($credentials['api_key'] ?? ''),
            (string) ($credentials['secret_key'] ?? ''),
        );
    }
}
