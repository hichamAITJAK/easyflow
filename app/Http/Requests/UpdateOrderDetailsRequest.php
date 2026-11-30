<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * The small things the order popup lets someone fix in place: the order's
 * note and how its parcel is to be handled. Each field is saved on its
 * own, as it is left, so every one is optional and only the ones sent are
 * touched.
 */
class UpdateOrderDetailsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->business_id !== null;
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'customer_address' => ['sometimes', 'required', 'string', 'max:1000'],
            'customer_city' => ['sometimes', 'nullable', 'string', 'max:255'],
            'customer_phone_secondary' => ['sometimes', 'nullable', 'string', 'max:30'],
            'preferred_delivery_time' => ['sometimes', 'nullable', Rule::in(['morning', 'afternoon', 'evening'])],
            'parcel_note' => ['sometimes', 'nullable', 'string', 'max:255'],
            'parcel_nature' => ['sometimes', 'nullable', 'string', 'max:255'],
            'parcel_open' => ['sometimes', 'boolean'],
            'parcel_fragile' => ['sometimes', 'boolean'],
            'parcel_replace' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return [
            'notes' => __('Order notes'),
            'parcel_note' => __('Note for the courier'),
            'parcel_nature' => __('Nature of goods'),
        ];
    }
}
