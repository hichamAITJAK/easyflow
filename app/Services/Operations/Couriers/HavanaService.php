<?php

namespace App\Services\Operations\Couriers;

use App\DTOs\Havana\HavanaParcelDTO;
use App\Enums\Courier;
use App\Enums\OrderDeliveryStatus;
use App\Interfaces\DeliveryCourierInterface;
use App\Interfaces\ProvidesTrackingHistory;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Connectivity\Havana\HavanaClient;
use App\Support\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Carbon;
use InvalidArgumentException;
use RuntimeException;

class HavanaService implements DeliveryCourierInterface, ProvidesTrackingHistory
{
    /** Havana's city + price export (city_id, ville, frais_livraison, frais_refus). */
    public const CITIES_FILE = 'data/havana-villes-tarifs.csv';

    /**
     * Havana's status codes and their French labels, exactly as its API
     * reference lists them. The label is what admins read in the parcel
     * history; a label and its code always map the same way.
     */
    private const LABELS = [
        'EN_ATTENTE_RAMASSAGE' => 'Nouvelle commande',
        'EN_ATTENTE_PREPARATION' => 'En attente de préparation',
        'EN_PREPARATION' => 'En attente de ramassage',
        'RAMASSAGE_PAS_DE_REPONSE' => 'Pas de réponse (ramassage)',
        'RAMASSAGE_INJOIGNABLE' => 'Injoignable (ramassage)',
        'RAMASSAGE_ANNULE' => 'Annulé (ramassage)',
        'RAMASSAGE_PAS_DE_REPONSE_2' => 'Pas de réponse 2 fois (ramassage)',
        'CONFIRME' => 'Confirmé',
        'MIS_EN_PROGRAMME' => 'Mis en programme',
        'RAMASSE' => 'Ramassé',
        'RECU_PAR_LIVREUR' => 'Reçu par livreur',
        'EXPEDIER' => 'Expédié',
        'PRET_POUR_DISTRIBUTION' => 'Prêt pour distribution',
        'EN_VOYAGE' => 'En voyage',
        'MISE_EN_DISTRIBUTION' => 'Mise en distribution',
        'EN_COURS' => 'En cours',
        'EN_LIVRAISON' => 'En livraison',
        'AU_HUB' => 'Retour au hub',
        'LIVRE' => 'Livré',
        'REMBOURSEMENT' => 'Remboursement',
        'CLIENT_INTERESSE' => 'Client intéressé',
        'REFUSE' => 'Refusé',
        'HORS_ZONE' => 'Hors zone',
        'PAS_INTERESSE' => 'Pas intéressé',
        'REPORTE' => 'Reporté',
        'PROGRAMME' => 'Programmé',
        'RELANCE' => 'Relancé',
        'NO_RESPONSE' => 'Pas de réponse',
        'NO_RESPONSE_1_FOIS' => 'Pas de réponse 1 fois',
        'NO_RESPONSE_2_FOIS' => 'Pas de réponse 2 fois',
        'NO_RESPONSE_3_FOIS' => 'Pas de réponse 3 fois',
        'NO_RESPONSE_JOUR_1' => 'Pas de réponse 1er jour',
        'NO_RESPONSE_JOUR_2' => 'Pas de réponse 2ème jour',
        'NO_RESPONSE_JOUR_3' => 'Pas de réponse 3ème jour',
        'INJOIGNABLE' => 'Injoignable',
        'BOITE_VOCALE' => 'Boite vocale',
        'CHANGEMENT_ADRESSE' => 'Changement adresse',
        'ECHANGE' => 'Échange',
        'FAUX_DESTINATION' => 'Faux destination',
        'MANQUE_DE_STOCK' => 'Manque de stock',
        'ANNULE' => 'Annulé',
        'ANNULE_FACTURE' => 'Annulé (facture conservée)',
        'DEMANDE_DE_RETOUR' => 'Demande de retour',
        'RETOUR' => 'Retour',
        'RETOUR_EN_PREPARATION' => 'Retour en préparation',
        'RETOUR_ENVOYE' => 'Retour envoyé',
        'RETOUR_PRET' => 'Retour prêt',
        'RETOUR_RAMASSE' => 'Retour ramassé',
        'RETOUR_RECU_PAR_AGENCE' => 'Reçu par agence Casa H',
        'RETOUR_RECU_PAR_CLIENT' => 'Retour reçu par client',
        'RETOUR_RECU_STOCK' => 'Retour reçu stock',
        'NUMERO_ERRONE' => 'Numéro erroné',
        'DEMANDE_DE_SUIVI' => 'Demande de suivi',
        'EN_COURS_DE_LIVRAISON' => 'En cours de livraison',
    ];

    public function __construct(private readonly ?DeliveryAccount $account = null) {}

    /**
     * Create a pickup order with Havana for the given order, shipping to
     * $city.
     *
     * The city goes by Havana's own id: a name must match theirs letter for
     * letter, and one invalid order fails the whole request.
     *
     * The answer quotes the delivery fee; the refusal fee comes from the
     * city's row in Havana's price list.
     *
     * @throws InvalidArgumentException if no city with a Havana id is available.
     * @throws RequestException|ConnectionException
     */
    public function addParcel(Order $order, ?DeleveryCourrierCity $city = null): HavanaParcelDTO
    {
        $cityId = $city?->external_courrier_id;

        if (! $cityId) {
            throw new InvalidArgumentException('Havana Express requires a destination city with a Havana city id.');
        }

        $created = $this->client()->createOrders([array_filter([
            'client_name' => mb_substr((string) $order->customer_name, 0, 255),
            'client_phone' => PhoneNumber::format($order->customer_phone) ?? (string) $order->customer_phone,
            'client_address' => (string) $order->customer_address,
            'city_id' => (int) $cityId,
            'product_name' => $this->productName($order),
            'price' => (float) $order->total_amount,
            'can_open' => (bool) $order->parcel_open,
            'has_change' => (bool) $order->parcel_replace,
            'notes' => $order->parcel_note ? mb_substr((string) $order->parcel_note, 0, 1000) : null,
            'external_ref' => mb_substr((string) ($order->reference ?? $order->id), 0, 100),
        ], fn ($value) => $value !== null)]);

        $parcel = $created[0] ?? [];

        if (($parcel['tracking_code'] ?? '') === '') {
            throw new RuntimeException('Havana Express accepted the order but returned no tracking code.');
        }

        return HavanaParcelDTO::fromArray($parcel, self::cityFees()[(string) $cityId]['refused'] ?? null);
    }

    /**
     * What the parcel holds, in one line Havana prints on the parcel: the
     * nature the agent typed, else the items with their quantities
     * ("2x Robe Longue (Gray), 1x Abaya"). The quantity is written into
     * the text and Havana's own `quantity` is left at 1, so the price sent
     * is always the whole amount to collect.
     */
    private function productName(Order $order): string
    {
        $nature = trim((string) $order->parcel_nature);

        if ($nature !== '') {
            return mb_substr($nature, 0, 500);
        }

        $items = $order->items()->get(['product_name_snapshot', 'quantity'])
            ->map(fn ($item) => "{$item->quantity}x {$item->product_name_snapshot}")
            ->implode(', ');

        return mb_substr($items !== '' ? $items : (string) ($order->reference ?? 'Colis'), 0, 500);
    }

    /**
     * Translate a Havana status — its code (MISE_EN_DISTRIBUTION) or its
     * French label (Mise en distribution) — into our OrderDeliveryStatus.
     *
     * Covers Havana's whole status reference. Pre-pickup steps map to null
     * (our own AWAITING_PICKUP is set by createShipment()), as do plain
     * notes (Client intéressé, Relancé, Demande de suivi…) and the refund
     * step, which say nothing about where the parcel is.
     *
     * Havana's "return received" steps stay "returned in transit": on our
     * side a return is only received once the warehouse scans it.
     *
     * @throws InvalidArgumentException if $status isn't one Havana reports.
     */
    public function mapDeliveryStatus(string $status): ?OrderDeliveryStatus
    {
        $code = self::codeOf($status)
            ?? throw new InvalidArgumentException("Unknown Havana Express delivery status [{$status}].");

        return match ($code) {
            'EN_ATTENTE_RAMASSAGE', 'EN_ATTENTE_PREPARATION', 'EN_PREPARATION',
            'RAMASSAGE_PAS_DE_REPONSE', 'RAMASSAGE_INJOIGNABLE', 'RAMASSAGE_PAS_DE_REPONSE_2',
            'CONFIRME', 'MIS_EN_PROGRAMME', 'CLIENT_INTERESSE', 'RELANCE',
            'DEMANDE_DE_SUIVI', 'REMBOURSEMENT', 'MANQUE_DE_STOCK' => null,
            'RAMASSE', 'RECU_PAR_LIVREUR', 'EXPEDIER', 'PRET_POUR_DISTRIBUTION',
            'EN_VOYAGE', 'EN_COURS', 'AU_HUB' => OrderDeliveryStatus::IN_TRANSIT,
            'MISE_EN_DISTRIBUTION', 'EN_LIVRAISON', 'EN_COURS_DE_LIVRAISON' => OrderDeliveryStatus::OUT_FOR_DELIVERY,
            'REPORTE', 'PROGRAMME' => OrderDeliveryStatus::POSTPONED,
            'HORS_ZONE', 'PAS_INTERESSE', 'NO_RESPONSE',
            'NO_RESPONSE_1_FOIS', 'NO_RESPONSE_2_FOIS', 'NO_RESPONSE_3_FOIS',
            'NO_RESPONSE_JOUR_1', 'NO_RESPONSE_JOUR_2', 'NO_RESPONSE_JOUR_3',
            'INJOIGNABLE', 'BOITE_VOCALE', 'FAUX_DESTINATION', 'NUMERO_ERRONE' => OrderDeliveryStatus::DELIVERY_ATTEMPT_FAILED,
            'CHANGEMENT_ADRESSE', 'ECHANGE' => OrderDeliveryStatus::CHANGED,
            'REFUSE' => OrderDeliveryStatus::REFUSED,
            'LIVRE' => OrderDeliveryStatus::DELIVERED,
            'DEMANDE_DE_RETOUR', 'RETOUR', 'RETOUR_EN_PREPARATION', 'RETOUR_ENVOYE',
            'RETOUR_PRET', 'RETOUR_RAMASSE', 'RETOUR_RECU_PAR_AGENCE',
            'RETOUR_RECU_PAR_CLIENT', 'RETOUR_RECU_STOCK' => OrderDeliveryStatus::RETURNED_IN_TRANSIT,
            'RAMASSAGE_ANNULE', 'ANNULE', 'ANNULE_FACTURE' => OrderDeliveryStatus::CANCELLED_AT_COURIER,
        };
    }

    /**
     * Havana's French label for a status code ("LIVRE" → "Livré"); the
     * value itself when it isn't a known code.
     */
    public static function label(string $status): string
    {
        $code = self::codeOf($status);

        return $code === null ? trim($status) : self::LABELS[$code];
    }

    /**
     * The code behind a status given as a code or as a label, whatever its
     * case; null for anything Havana doesn't list.
     */
    private static function codeOf(string $status): ?string
    {
        $value = trim($status);
        $upper = strtoupper($value);

        if (isset(self::LABELS[$upper])) {
            return $upper;
        }

        foreach (self::LABELS as $code => $label) {
            if (mb_strtolower($label) === mb_strtolower($value)) {
                return $code;
            }
        }

        return null;
    }

    /**
     * The parcel's current status code. Null when Havana doesn't know this
     * tracking code, so one unknown parcel never fails the whole poll.
     *
     * @throws RequestException|ConnectionException on a real API failure.
     */
    public function getCurrentStatus(string $trackingNumber): ?string
    {
        $status = $this->find($trackingNumber)['status'] ?? null;

        return is_string($status) && $status !== '' ? $status : null;
    }

    /**
     * Havana only reports where the parcel is now, never its past steps,
     * so the "history" is that single step. Each poll that finds a new
     * status adds one more line to the parcel's history on our side, and
     * the unique key on (order, status, time) drops the repeats.
     *
     * @return list<array{status: string, happened_at: Carbon|null, payment_state: string|null}>
     *
     * @throws RequestException|ConnectionException on a real API failure.
     */
    public function getTrackingHistory(string $trackingNumber): array
    {
        $parcel = $this->find($trackingNumber);
        $status = $parcel['status'] ?? null;

        if (! is_string($status) || $status === '') {
            return [];
        }

        $payment = $parcel['payment']['status'] ?? null;

        return [[
            'status' => self::label($status),
            'happened_at' => self::parseTime($parcel['updated_at'] ?? null),
            'payment_state' => match ($payment) {
                'paid' => 'Payé',
                'unpaid' => 'Non Payé',
                default => null,
            },
        ]];
    }

    /**
     * @return array<string, mixed>
     *
     * @throws RequestException|ConnectionException
     */
    private function find(string $trackingNumber): array
    {
        foreach ($this->client()->getStatuses([$trackingNumber]) as $parcel) {
            if (($parcel['tracking_code'] ?? null) === $trackingNumber) {
                return $parcel;
            }
        }

        return [];
    }

    /**
     * Load Havana's city list. It has no cities endpoint, so the list
     * comes from its export file, the same for every account.
     *
     * @throws RuntimeException if the courier isn't seeded or the file is missing.
     */
    public function syncCities(): void
    {
        self::upsertCities();
    }

    /**
     * Upsert every city of the export, keyed on Havana's city id.
     *
     * @throws RuntimeException if the courier isn't seeded or the file is missing.
     */
    public static function upsertCities(): int
    {
        $courier = DeliveryCourrier::where('slug', Courier::HAVANA->value)->first()
            ?? throw new RuntimeException('Havana Express courier is not seeded yet');

        $rows = self::cityRows();
        $now = now();

        // The table has no unique key to upsert on, and 1500 cities one
        // query at a time would make connecting an account slow: the
        // known ones are read once, and only what is new or renamed is
        // written.
        $known = DeleveryCourrierCity::where('courrier_id', $courier->id)
            ->whereNotNull('external_courrier_id')
            ->pluck('name', 'external_courrier_id');

        $new = [];

        foreach ($rows as $row) {
            if (! $known->has($row['id'])) {
                $new[] = [
                    'courrier_id' => $courier->id,
                    'external_courrier_id' => $row['id'],
                    'name' => $row['name'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            } elseif ($known[$row['id']] !== $row['name']) {
                DeleveryCourrierCity::where('courrier_id', $courier->id)
                    ->where('external_courrier_id', $row['id'])
                    ->update(['name' => $row['name'], 'updated_at' => $now]);
            }
        }

        foreach (array_chunk($new, 500) as $chunk) {
            DeleveryCourrierCity::insert($chunk);
        }

        return count($rows);
    }

    /**
     * Havana's delivery and refusal fee per city id, from its price list.
     * These are the list prices: the delivery fee actually charged is the
     * one Havana returns when the parcel is created.
     *
     * @return array<string, array{delivered: ?float, refused: ?float}>
     */
    public static function cityFees(): array
    {
        static $fees = null;

        return $fees ??= collect(self::cityRows())
            ->mapWithKeys(fn (array $row) => [$row['id'] => ['delivered' => $row['delivered'], 'refused' => $row['refused']]])
            ->all();
    }

    /**
     * @return list<array{id: string, name: string, delivered: ?float, refused: ?float}>
     *
     * @throws RuntimeException if the file is missing.
     */
    private static function cityRows(): array
    {
        $path = database_path(self::CITIES_FILE);
        $handle = is_file($path) ? fopen($path, 'r') : false;

        if ($handle === false) {
            throw new RuntimeException("cities file not found at [{$path}]");
        }

        $rows = [];

        while (($row = fgetcsv($handle, escape: '\\')) !== false) {
            $id = trim((string) ($row[0] ?? ''));
            $name = trim((string) ($row[1] ?? ''));

            // Also skips the header line.
            if (! ctype_digit($id) || $name === '') {
                continue;
            }

            $rows[] = [
                'id' => $id,
                'name' => $name,
                'delivered' => is_numeric($row[2] ?? null) ? (float) $row[2] : null,
                'refused' => is_numeric($row[3] ?? null) ? (float) $row[3] : null,
            ];
        }

        fclose($handle);

        return $rows;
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

    private function client(): HavanaClient
    {
        $credentials = json_decode((string) $this->account?->api_credentials, true) ?? [];

        return new HavanaClient((string) ($credentials['api_key'] ?? ''));
    }
}
