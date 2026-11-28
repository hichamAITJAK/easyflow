<?php

namespace App\Http\Controllers\Webhooks;

use App\Enums\Courier;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderReturnReason;
use App\Http\Controllers\Controller;
use App\Models\Business;
use App\Models\CourierTrackingEvent;
use App\Models\DeliveryAccount;
use App\Models\Order;
use App\Services\Operations\Couriers\HavanaService;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;

class HavanaWebhookController extends Controller
{
    /** Havana's own limit: a request older than this is refused. */
    private const MAX_AGE_SECONDS = 300;

    public function __construct(private readonly OrderService $orderService) {}

    /**
     * Receive a Havana Express webhook and move the order along.
     *
     * Each vendor sets the webhook up in their own Havana dashboard, so the
     * URL names the business and the signature is checked against the
     * webhook secret saved on that business's Havana account(s).
     * X-Havana-Signature is "sha256=" + HMAC-SHA256 of
     * "<X-Havana-Timestamp>.<raw body>". Without a saved secret every call
     * is refused, so nobody can forge a "delivered".
     *
     * Any 2xx is an acknowledgement and anything else is retried for a day,
     * so a parcel we don't know, a status we can't map and the events we
     * don't act on (ping, order.payment_changed) all answer 200. Havana
     * asks for {"received": true} so its test button can confirm us.
     */
    public function handle(Request $request, Business $business): JsonResponse
    {
        $account = $this->signingAccount($request, $business);

        if ($account === null) {
            Log::warning("Havana webhook rejected for business #{$business->id}: bad, missing or expired signature.");

            return response()->json(['error' => 'Invalid webhook signature.'], 401);
        }

        $payload = $request->json()->all();
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];

        if (($payload['type'] ?? null) !== 'order.status_changed') {
            return $this->received();
        }

        $code = (string) ($data['tracking_code'] ?? '');
        $status = (string) ($data['status'] ?? '');

        $order = $code === '' ? null : Order::withoutGlobalScopes()
            ->where('business_id', $business->id)
            ->where('courier_slug', Courier::HAVANA->value)
            ->where('courier_tracking_number', $code)
            ->first();

        if (! $order || $status === '') {
            return $this->received();
        }

        try {
            $newStatus = (new HavanaService)->mapDeliveryStatus($status);
        } catch (InvalidArgumentException) {
            Log::warning("Havana webhook: unknown status [{$status}] for order #{$order->id}; status unchanged.");
            $newStatus = null;
        }

        $happenedAt = HavanaService::parseTime($data['occurred_at'] ?? $payload['created_at'] ?? null) ?? now();

        // Havana can deliver an older event after a newer one (a retry).
        // It is still written to the history, at its own time, but only
        // the newest step may move the order.
        $isLatest = ! CourierTrackingEvent::withoutGlobalScopes()
            ->where('order_id', $order->id)
            ->where('happened_at', '>', $happenedAt)
            ->exists();

        // The unique key on (order, status, time) drops a repeated delivery.
        CourierTrackingEvent::withoutGlobalScopes()->insertOrIgnore([
            'business_id' => $order->business_id,
            'order_id' => $order->id,
            'status' => HavanaService::label($status),
            'delivery_status' => $newStatus?->value,
            'payment_state' => null,
            'happened_at' => $happenedAt,
            'created_at' => now(),
        ]);

        // A parcel already finished keeps its status, same as the poll.
        $finished = ! $order->is_delivery_active && $order->delivery_status !== null;

        if ($newStatus !== null && $isLatest && ! $finished && $newStatus !== $order->delivery_status) {
            $this->orderService->updateDeliveryStatus(
                $order,
                $newStatus,
                returnReasonCode: $newStatus === OrderDeliveryStatus::RETURNED_IN_TRANSIT ? OrderReturnReason::OTHER : null,
            );
        }

        return $this->received();
    }

    /**
     * The business's Havana account whose webhook secret signed this
     * request; null when none did, or the request is too old.
     */
    private function signingAccount(Request $request, Business $business): ?DeliveryAccount
    {
        $timestamp = (string) $request->header('X-Havana-Timestamp');
        $signature = (string) $request->header('X-Havana-Signature');

        if ($signature === '' || ! ctype_digit($timestamp) || abs(time() - (int) $timestamp) > self::MAX_AGE_SECONDS) {
            return null;
        }

        $accounts = DeliveryAccount::withoutGlobalScopes()
            ->where('business_id', $business->id)
            ->whereHas('courier', fn ($query) => $query->where('slug', Courier::HAVANA->value))
            ->get();

        foreach ($accounts as $account) {
            $secret = (string) $account->webhook_secret;

            if ($secret === '') {
                continue;
            }

            $expected = 'sha256='.hash_hmac('sha256', $timestamp.'.'.$request->getContent(), $secret);

            if (hash_equals($expected, $signature)) {
                return $account;
            }
        }

        return null;
    }

    private function received(): JsonResponse
    {
        return response()->json(['received' => true]);
    }
}
