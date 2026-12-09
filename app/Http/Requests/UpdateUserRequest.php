<?php

namespace App\Http\Requests;

use App\Concerns\UserValidationRules;
use App\Enums\UserRole;
use App\Models\User;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateUserRequest extends FormRequest
{
    use UserValidationRules;

    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return $this->user()->can('manage-team');
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        /** @var User $user */
        $user = $this->route('user');

        return [
            ...$this->userRules($user->id),
            // A fulfilment manager adds fulfilment agents only.
            ...($this->user()->role === UserRole::FULFILMENT_MANAGER
                ? ['role' => ['required', Rule::in([UserRole::FULFILMENT_AGENT->value])]]
                : []),
            'password' => $this->optionalPasswordRules(),
            ...match ($this->input('role')) {
                UserRole::CONFIRMATION_AGENT->value => $this->confirmationAgentRules((int) $this->user()->business_id),
                UserRole::FULFILMENT_AGENT->value => $this->fulfilmentAgentRules((int) $this->user()->business_id),
                default => [],
            },
        ];
    }
}
