<?php

namespace App\DTOs\Havana;

/**
 * A Havana Express pickup order, as returned by POST /orders.
 *
 * trackingNumber/deliveryCost/returnedCost/refusedCost follow the same
 * naming as every other courier's parcel-result DTO (see SenditParcelDTO /
 * OnesstaParcelDTO), so OrderService::createShipment() can read them
 * regardless of which courier answered.
 *
 * Havana quotes the delivery fee in the answer itself. The refusal fee is
 * not in the answer; it comes from the city's row in Havana's price list
 * and is passed in by the service. Havana lists no separate return fee.
 */
readonly class HavanaParcelDTO
{
    public function __construct(
        public string $trackingNumber,
        public ?int $id,
        public ?string $externalRef,
        /** Havana's status code, fed into mapDeliveryStatus(). */
        public ?string $status,
        public ?string $cityName,
        public ?float $deliveryCost = null,
        public ?float $returnedCost = null,
        public ?float $refusedCost = null,
    ) {}

    /**
     * @param  array<string, mixed>  $order  One entry of the answer's `orders` list.
     */
    public static function fromArray(array $order, ?float $refusedCost = null): self
    {
        $string = fn (string $key) => isset($order[$key]) && $order[$key] !== '' ? (string) $order[$key] : null;

        return new self(
            trackingNumber: (string) ($order['tracking_code'] ?? ''),
            id: isset($order['order_id']) ? (int) $order['order_id'] : null,
            externalRef: $string('external_ref'),
            status: $string('status'),
            cityName: $string('city'),
            deliveryCost: is_numeric($order['delivery_fee'] ?? null) ? (float) $order['delivery_fee'] : null,
            returnedCost: null,
            refusedCost: $refusedCost,
        );
    }
}
