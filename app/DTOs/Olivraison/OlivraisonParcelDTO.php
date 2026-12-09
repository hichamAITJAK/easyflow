<?php

namespace App\DTOs\Olivraison;

/**
 * An Olivraison package, as returned by POST /package.
 *
 * trackingNumber/deliveryCost/returnedCost/refusedCost follow the same
 * naming as every other courier's parcel-result DTO (see SenditParcelDTO /
 * HavanaParcelDTO), so OrderService::createShipment() can read them
 * regardless of which courier answered.
 *
 * The creation answer carries no fee. The fees are read from the
 * package's own details (GET /package/{trackingID}), which quote this
 * account's prices: deliveryFees, returnedFees, and canceledFees, which
 * is what a refusal costs (Olivraison calls a refused parcel CANCELED).
 */
readonly class OlivraisonParcelDTO
{
    public function __construct(
        public string $trackingNumber,
        /** Olivraison's status code, fed into mapDeliveryStatus(). */
        public ?string $status,
        public ?string $partnerTrackingId,
        public ?string $warehouse,
        public ?float $deliveryCost = null,
        public ?float $returnedCost = null,
        public ?float $refusedCost = null,
    ) {}

    /**
     * @param  array<string, mixed>  $created  The POST /package answer.
     * @param  array<string, mixed>  $details  The GET /package/{trackingID} answer, when it could be read.
     */
    public static function fromArray(array $created, array $details = []): self
    {
        $string = fn (string $key) => isset($created[$key]) && $created[$key] !== '' ? (string) $created[$key] : null;
        $fee = fn (string $key) => is_numeric($details[$key] ?? null) ? (float) $details[$key] : null;

        return new self(
            trackingNumber: (string) ($created['trackingID'] ?? ''),
            status: $string('status'),
            partnerTrackingId: $string('partnerTrackingID'),
            warehouse: $string('warehouse'),
            deliveryCost: $fee('deliveryFees'),
            returnedCost: $fee('returnedFees'),
            refusedCost: $fee('canceledFees'),
        );
    }
}
