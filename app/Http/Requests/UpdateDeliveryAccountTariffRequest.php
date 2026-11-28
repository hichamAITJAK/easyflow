<?php

namespace App\Http\Requests;

use App\Models\DeliveryAccount;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

/**
 * The business's own prices on one courier account. Every price is
 * optional: an empty field means "no price of my own", not zero.
 */
class UpdateDeliveryAccountTariffRequest extends FormRequest
{
    public function authorize(): bool
    {
        /** @var DeliveryAccount $account */
        $account = $this->route('deliveryAccount');

        return $account->business_id === $this->user()->business_id;
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        $price = ['nullable', 'numeric', 'min:0', 'max:9999'];

        return [
            'max_delivery' => $price,
            'refused' => $price,
        ];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return [
            'max_delivery' => __('Maximum delivery price'),
            'refused' => __('Refused parcel price'),
        ];
    }
}
