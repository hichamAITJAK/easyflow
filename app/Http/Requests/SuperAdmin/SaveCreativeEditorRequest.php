<?php

namespace App\Http\Requests\SuperAdmin;

use App\Concerns\AvatarValidationRules;
use App\Enums\UserStatus;
use App\Models\User;
use App\Rules\UniqueUserPhone;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Creating or editing a creatives editor: who he is and how he signs in.
 * He is paid per validated content request, so there is no pay block.
 */
class SaveCreativeEditorRequest extends FormRequest
{
    use AvatarValidationRules;

    public function authorize(): bool
    {
        return $this->user()->can('manage-platform');
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        /** @var User|null $editor */
        $editor = $this->route('editor');

        return [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique(User::class, 'email')->ignore($editor?->id)],
            'phone' => ['nullable', 'string', 'max:30', new UniqueUserPhone($editor?->id)],
            // Required when creating; left empty on an edit to keep the current one.
            'password' => [$editor === null ? 'required' : 'nullable', 'string', Password::default(), 'confirmed'],
            'status' => ['sometimes', Rule::enum(UserStatus::class)],
            ...$this->avatarRules(),
        ];
    }
}
