<?php

namespace App\Http\Controllers\DeliveryCouriers;

use App\Http\Controllers\Concerns\ConnectsDeliveryAccount;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreDeliveryAccountRequest;
use App\Http\Requests\UpdateDeliveryAccountTariffRequest;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Services\Operations\Couriers\CourierTariffService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class DeliveryCourrierConnectionController extends Controller
{
    use ConnectsDeliveryAccount;

    /**
     * List the business's existing courier connections.
     */
    public function index(Request $request): Response
    {
        abort_if($request->user()->business_id === null, 403);

        $accounts = DeliveryAccount::with('courier', 'collectCity')
            ->where('business_id', $request->user()->business_id)
            ->get();

        return Inertia::render('delivery-couriers/index', [
            'accounts' => $accounts,
        ]);
    }

    /**
     * List every available courier for the business to connect.
     */
    public function create(Request $request): Response
    {
        abort_if($request->user()->business_id === null, 403);

        return Inertia::render('delivery-couriers/create', [
            'couriers' => DeliveryCourrier::orderBy('name')->get(),
            'citiesByCourier' => DeleveryCourrierCity::orderBy('name')->get()->groupBy('courrier_id'),
            'businessSlug' => $request->user()->business->slug,
        ]);
    }

    /**
     * Connect a delivery courier for the current user's business.
     */
    public function store(StoreDeliveryAccountRequest $request): RedirectResponse
    {
        $data = $request->validated();
        $courier = DeliveryCourrier::findOrFail((int) $data['courier_id']);

        $result = $this->testAndCreateDeliveryAccount($request->user()->business_id, $courier, $data);

        if ($result instanceof RedirectResponse) {
            return $result;
        }

        return to_route('delivery-couriers.connected', $result);
    }

    /**
     * Show the success page for a newly connected delivery account.
     */
    public function connected(Request $request, DeliveryAccount $deliveryAccount): Response
    {
        abort_unless($deliveryAccount->business_id === $request->user()->business_id, 403);

        return Inertia::render('delivery-couriers/connected', [
            'account' => $deliveryAccount->load('courier', 'collectCity'),
        ]);
    }

    /**
     * Save the business's own prices on one courier account: the maximum a
     * delivered parcel costs it, and what a refused parcel costs. They
     * apply from the next status change on; parcels
     * already finished are filled with couriers:apply-tariffs.
     */
    public function updateTariff(UpdateDeliveryAccountTariffRequest $request, DeliveryAccount $deliveryAccount): RedirectResponse
    {
        $data = $request->validated();

        $tariff = CourierTariffService::clean([
            'max_delivery' => $data['max_delivery'] ?? null,
            'refused' => $data['refused'] ?? null,
        ]);

        $deliveryAccount->update(['tariff' => $tariff === [] ? null : $tariff]);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Prices saved.')]);

        return to_route('delivery-couriers.index');
    }

    /**
     * Disconnect a delivery account.
     */
    public function destroy(Request $request, DeliveryAccount $deliveryAccount): RedirectResponse
    {
        abort_unless($deliveryAccount->business_id === $request->user()->business_id, 403);

        $deliveryAccount->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Delivery courier disconnected.')]);

        return to_route('delivery-couriers.index');
    }
}
