<?php

namespace App\Services\Operations\Couriers;

use App\Enums\Courier;
use App\Enums\OrderDeliveryStatus;
use App\Models\CourierCityRate;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * What a courier parcel costs the business, worked out from price lists
 * rather than read from the courier.
 *
 * Some couriers quote no price through their API (Coliix, Ameex), and any
 * business can negotiate its own deal, so the cost comes from two places:
 *
 *  - the courier's public price list per pickup city (courier_city_rates);
 *  - the business's own deal on the account (delivery_accounts.tariff):
 *    the maximum a delivered parcel costs it, and the price of a refused
 *    parcel.
 *
 * Delivery price of a city: the public price, capped at the account's
 * maximum. A city on no public list costs the maximum; with no maximum
 * the public price stands; with neither, nothing is known.
 *
 * The cost is only known once the parcel has an outcome, so it is written
 * when the delivery status changes, never when the parcel is created:
 * delivered pays the delivery price, refused pays the refused price, a
 * return or a cancellation adds nothing, and a parcel still on its way
 * costs nothing yet.
 */
class CourierTariffService
{
    /** Public price lists shipped with the app, per courier: pickup city => file under database/. */
    private const PRICE_LISTS = [
        Courier::COLIIX->value => [
            'Agadir' => 'data/coliix-tarifs-pickup-agadir.csv',
            'Casablanca' => 'data/coliix-tarifs-pickup-casablanca.csv',
        ],
    ];

    /**
     * The cost columns an order should carry once it reaches $status, or
     * null when this account's costs are not ours to work out (no deal on
     * the account and no public list for its pickup city): those keep
     * whatever the courier's API quoted.
     *
     * @return array{delivery_cost: ?float, refused_cost: ?float, returned_cost: ?float}|null
     */
    public function costsFor(Order $order, OrderDeliveryStatus $status): ?array
    {
        $account = $order->delivery_account_id === null ? null : $order->deliveryAccount;

        if ($account === null || ! $this->appliesTo($account)) {
            return null;
        }

        $tariff = $this->tariffOf($account);

        return match ($status) {
            OrderDeliveryStatus::DELIVERED => [
                'delivery_cost' => $this->deliveryPrice($account, (string) $order->customer_city),
                'refused_cost' => 0.0,
                'returned_cost' => 0.0,
            ],
            OrderDeliveryStatus::REFUSED => [
                'delivery_cost' => 0.0,
                'refused_cost' => $tariff['refused'] ?? 0.0,
                'returned_cost' => 0.0,
            ],
            // A refused parcel then travels back: what the refusal cost
            // stays, and the way back is free.
            OrderDeliveryStatus::RETURNED_IN_TRANSIT, OrderDeliveryStatus::RETURN_RECEIVED,
            OrderDeliveryStatus::CANCELLED_AT_COURIER => [
                'delivery_cost' => 0.0,
                'refused_cost' => (float) ($order->refused_cost ?? 0),
                'returned_cost' => 0.0,
            ],
            // Still on its way: nothing is owed yet. This also undoes the
            // cost of a "delivered" or "refused" set by mistake.
            default => [
                'delivery_cost' => null,
                'refused_cost' => null,
                'returned_cost' => null,
            ],
        };
    }

    /**
     * Whether this account's costs come from price lists: it has its own
     * deal, or its courier has a public list for its pickup city.
     */
    public function appliesTo(DeliveryAccount $account): bool
    {
        if ($this->tariffOf($account) !== []) {
            return true;
        }

        $pickup = $this->pickupKey($account);

        return $pickup !== null && CourierCityRate::where('courier_id', $account->courier_id)
            ->where('pickup_key', $pickup)
            ->exists();
    }

    /**
     * What delivering to $cityName costs on this account; null when
     * nothing says.
     */
    public function deliveryPrice(DeliveryAccount $account, string $cityName): ?float
    {
        $public = $this->publicRate($account, $cityName)?->delivery_fee;
        $public = $public === null ? null : (float) $public;
        $max = $this->tariffOf($account)['max_delivery'] ?? null;

        if ($public === null) {
            return $max;
        }

        return $max === null ? $public : min($public, $max);
    }

    /**
     * The account's own deal, cleaned: only the keys that are set.
     *
     * @return array{max_delivery?: float, refused?: float}
     */
    public function tariffOf(DeliveryAccount $account): array
    {
        return self::clean(is_array($account->tariff) ? $account->tariff : []);
    }

    /**
     * Keep only the prices that are really set, so an empty form saves as
     * "no deal" rather than as zeros.
     *
     * @param  array<string, mixed>  $tariff
     * @return array{max_delivery?: float, refused?: float}
     */
    public static function clean(array $tariff): array
    {
        $clean = [];

        foreach (['max_delivery', 'refused'] as $key) {
            if (is_numeric($tariff[$key] ?? null)) {
                $clean[$key] = round((float) $tariff[$key], 2);
            }
        }

        return $clean;
    }

    private function publicRate(DeliveryAccount $account, string $cityName): ?CourierCityRate
    {
        $pickup = $this->pickupKey($account);

        if ($pickup === null || trim($cityName) === '') {
            return null;
        }

        return CourierCityRate::where('courier_id', $account->courier_id)
            ->where('pickup_key', $pickup)
            ->where('city_key', self::key($cityName))
            ->first();
    }

    private function pickupKey(DeliveryAccount $account): ?string
    {
        $name = $account->collectCity?->name;

        return $name === null || trim($name) === '' ? null : self::key($name);
    }

    /**
     * A city name as a lookup key: lowercase, no accents, single spaces
     * ("  Béni  Mellal " and "beni mellal" are the same city).
     */
    public static function key(string $name): string
    {
        return trim((string) preg_replace('/[^a-z0-9]+/', ' ', Str::lower(Str::ascii($name))));
    }

    /**
     * Load a courier's public price lists from their files. Returns the
     * number of prices loaded; zero for a courier that ships with no list.
     *
     * @throws RuntimeException if the courier isn't seeded or a file is missing.
     */
    public function loadPublicRates(Courier $courier): int
    {
        $lists = self::PRICE_LISTS[$courier->value] ?? [];

        if ($lists === []) {
            return 0;
        }

        $model = DeliveryCourrier::where('slug', $courier->value)->first()
            ?? throw new RuntimeException("{$courier->value} courier is not seeded yet");

        $count = 0;

        foreach ($lists as $pickup => $file) {
            $rows = $this->readPriceList(database_path($file));
            $pickupKey = self::key($pickup);
            $now = now();

            // Replaced as a whole, so a city the courier dropped from its
            // list does not keep an old price.
            CourierCityRate::where('courier_id', $model->id)->where('pickup_key', $pickupKey)->delete();

            foreach (array_chunk(array_values($rows), 500) as $chunk) {
                CourierCityRate::insert(array_map(fn (array $row) => [
                    'courier_id' => $model->id,
                    'pickup_key' => $pickupKey,
                    'city_key' => $row['key'],
                    'city_name' => $row['name'],
                    'delivery_fee' => $row['delivery'],
                    'return_fee' => $row['return'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ], $chunk));
            }

            $count += count($rows);
        }

        return $count;
    }

    /**
     * Read a "Réf, Ville, Frais de livraison, Frais de retour" export.
     * Prices read "35 DH" or "Gratuit". A city listed twice (two refs, one
     * name) keeps its first line.
     *
     * @return array<string, array{key: string, name: string, delivery: ?float, return: ?float}>
     *
     * @throws RuntimeException if the file is missing.
     */
    private function readPriceList(string $path): array
    {
        $handle = is_file($path) ? fopen($path, 'r') : false;

        if ($handle === false) {
            throw new RuntimeException("price list not found at [{$path}]");
        }

        $rows = [];
        $isHeader = true;

        while (($row = fgetcsv($handle, escape: '\\')) !== false) {
            if ($isHeader) {
                $isHeader = false;

                continue;
            }

            $name = trim((string) ($row[1] ?? ''));
            $key = self::key($name);

            if ($key === '' || isset($rows[$key])) {
                continue;
            }

            $rows[$key] = [
                'key' => $key,
                'name' => $name,
                'delivery' => self::price($row[2] ?? null),
                'return' => self::price($row[3] ?? null),
            ];
        }

        fclose($handle);

        return $rows;
    }

    private static function price(mixed $value): ?float
    {
        $value = trim((string) $value);

        if ($value === '') {
            return null;
        }

        if (Str::lower($value) === 'gratuit') {
            return 0.0;
        }

        return preg_match('/\d+(?:[.,]\d+)?/', $value, $match) === 1
            ? (float) str_replace(',', '.', $match[0])
            : null;
    }
}
