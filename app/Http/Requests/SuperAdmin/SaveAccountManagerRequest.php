<?php

namespace App\Http\Requests\SuperAdmin;

use App\Enums\CommissionPaymentMode;
use App\Enums\SalaryPeriod;
use App\Enums\UserStatus;
use App\Models\Business;
use App\Models\User;
use App\Rules\UniqueUserPhone;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\Validator;

/**
 * Creating or editing an account manager: who he is, how the platform
 * pays him, and the businesses he holds with the amount he earns on each
 * of their delivered orders.
 */
class SaveAccountManagerRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('manage-platform');
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        /** @var User|null $manager */
        $manager = $this->route('accountManager');
        $paysCommission = in_array($this->input('payment_mode'), [
            CommissionPaymentMode::COMMISSION->value,
            CommissionPaymentMode::SALARY_AND_COMMISSION->value,
        ], true);

        return [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique(User::class, 'email')->ignore($manager?->id)],
            'phone' => ['nullable', 'string', 'max:30', new UniqueUserPhone($manager?->id)],
            // Required when creating; left empty on an edit to keep the current one.
            'password' => [$manager === null ? 'required' : 'nullable', 'string', Password::default(), 'confirmed'],
            'status' => ['sometimes', Rule::in([UserStatus::ACTIVE->value, UserStatus::DISABLED->value])],

            'payment_mode' => ['required', Rule::enum(CommissionPaymentMode::class)],
            'salary_amount' => ['required_if:payment_mode,salary,salary_and_commission', 'nullable', 'numeric', 'min:0', 'max:99999999'],
            'salary_period' => ['required_if:payment_mode,salary,salary_and_commission', 'nullable', Rule::enum(SalaryPeriod::class)],

            'businesses' => ['present', 'array'],
            'businesses.*.business_id' => ['required', 'integer', 'distinct', Rule::exists(Business::class, 'id')],
            // The amount per delivered order: needed only when he is paid one.
            'businesses.*.commission' => [$paysCommission ? 'required' : 'nullable', 'numeric', 'min:0', 'max:99999'],
        ];
    }

    /**
     * A business has one account manager: one held by somebody else
     * cannot be given to this one.
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                /** @var User|null $manager */
                $manager = $this->route('accountManager');
                $ids = collect($this->input('businesses', []))->pluck('business_id')->filter()->all();

                $taken = Business::whereIn('id', $ids)
                    ->whereNotNull('account_manager_id')
                    ->when($manager !== null, fn ($query) => $query->where('account_manager_id', '!=', $manager->id))
                    ->pluck('name');

                foreach ($taken as $name) {
                    $validator->errors()->add('businesses', __(':business already has an account manager.', ['business' => $name]));
                }
            },
        ];
    }

    /**
     * @return array<int, float|null> business id => amount per delivered order
     */
    public function commissions(): array
    {
        return collect($this->validated('businesses', []))
            ->mapWithKeys(fn (array $row) => [
                (int) $row['business_id'] => isset($row['commission']) && $row['commission'] !== '' ? (float) $row['commission'] : null,
            ])
            ->all();
    }
}
