<?php

namespace App\Concerns;

use Closure;

trait AvatarValidationRules
{
    /**
     * The photo fields of a user form: an upload, a preset, or removal.
     *
     * @return array<string, array<int, mixed>>
     */
    protected function avatarRules(): array
    {
        return [
            'avatar' => ['nullable', 'image', 'max:2048'],
            'avatar_preset' => [
                'nullable',
                'string',
                'regex:/^[a-z0-9_]+\.png$/',
                function (string $attribute, mixed $value, Closure $fail) {
                    if (! is_file(public_path('assets/images/avatars/'.$value))) {
                        $fail(__('The selected avatar is invalid.'));
                    }
                },
            ],
            'remove_avatar' => ['nullable', 'boolean'],
        ];
    }
}
