<?php

namespace App\Http\Requests\Research;

use App\Enums\ResearchTaskKind;
use App\Enums\UserRole;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** A research card as the super admin writes it. */
class SaveResearchTaskRequest extends FormRequest
{
    public const MAX_IMAGES = 10;

    public function authorize(): bool
    {
        return $this->user()?->can('manage-research') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'max:160'],
            'kind' => ['required', Rule::enum(ResearchTaskKind::class)],
            'assignee_id' => [
                'required',
                'integer',
                Rule::exists(User::class, 'id')->where('role', UserRole::FULFILMENT_MANAGER->value),
            ],
            'due_on' => ['nullable', 'date'],
            'description' => ['nullable', 'string', 'max:5000'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'links' => ['nullable', 'array', 'max:20'],
            'links.*' => ['nullable', 'url', 'max:2048'],
            'items' => ['nullable', 'array', 'max:50'],
            'items.*.id' => ['nullable', 'integer'],
            'items.*.body' => ['nullable', 'string', 'max:255'],
            'images' => ['nullable', 'array', 'max:'.self::MAX_IMAGES],
            'images.*' => ['image', 'mimes:jpg,jpeg,png,webp,gif', 'max:8192'],
            // The photos in their order, the first one being the cover:
            // "e:<id>" for one already saved, "n:<index>" for the new one
            // at that index of `images`.
            'image_order' => ['nullable', 'array', 'max:'.(self::MAX_IMAGES * 2)],
            'image_order.*' => ['string', 'regex:/^[en]:[0-9]+$/'],
            'remove_image_ids' => ['nullable', 'array'],
            'remove_image_ids.*' => ['integer'],
        ];
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'assignee_id' => __('fulfilment manager'),
            'links.*' => __('link'),
            'images.*' => __('image'),
        ];
    }
}
