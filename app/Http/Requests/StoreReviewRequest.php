<?php

namespace App\Http\Requests;

use App\Enums\ReviewKind;
use App\Models\Order;
use App\Models\Product;
use App\Models\Review;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Saving a review: one product, what the customer sent (files of one kind,
 * or their words), and a few optional details taken from the chat.
 */
class StoreReviewRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('manage-reviews');
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        $businessId = $this->user()->business_id;
        $kind = ReviewKind::tryFrom((string) $this->input('kind'));
        $isText = $kind === ReviewKind::TEXT;

        return [
            'product_id' => ['required', Rule::exists(Product::class, 'id')->where('business_id', $businessId)],
            'order_id' => ['nullable', Rule::exists(Order::class, 'id')->where('business_id', $businessId)],
            'kind' => ['required', Rule::enum(ReviewKind::class)],

            // The customer's own words: the whole review for a text one.
            'text' => [$isText ? 'required' : 'prohibited', 'nullable', 'string', 'max:2000'],

            // A long chat can take several screenshots; a voice message or
            // a video is always one file.
            'files' => [$isText ? 'prohibited' : 'required', 'array', 'min:1', 'max:'.($kind === ReviewKind::SCREENSHOT ? ReviewKind::MAX_SCREENSHOTS : 1)],
            'files.*' => $this->fileRules($kind),

            // Read from the file by the browser. The server has no tool to
            // measure it, so the 10-second rule is enforced on this figure.
            'duration' => ['nullable', 'numeric', 'min:0', $kind === ReviewKind::VIDEO ? 'max:'.ReviewKind::MAX_VIDEO_SECONDS : 'max:3600'],

            'transcript' => ['nullable', 'string', 'max:2000'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'customer_city' => ['nullable', 'string', 'max:255'],
            'source' => ['nullable', Rule::in(Review::SOURCES)],
            'note' => ['nullable', 'string', 'max:255'],
            'consent' => ['nullable', 'boolean'],
        ];
    }

    /**
     * @return array<int, mixed>
     */
    private function fileRules(?ReviewKind $kind): array
    {
        if ($kind === null || $kind === ReviewKind::TEXT) {
            return ['prohibited'];
        }

        $content = match ($kind) {
            ReviewKind::SCREENSHOT => 'mimes:jpg,jpeg,png,webp',
            // Phones label the same voice file in several ways (an .m4a is
            // often "video/mp4", an .ogg "application/ogg").
            ReviewKind::VOICE => 'mimetypes:audio/*,application/ogg,video/ogg,video/mp4,application/octet-stream',
            default => 'mimetypes:video/mp4,video/quicktime,video/x-m4v,application/octet-stream',
        };

        return ['file', 'extensions:'.implode(',', $kind->extensions()), $content, 'max:'.$kind->maxKilobytes()];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'files.*.max' => __('This file is too large. The limit is :max MB.', ['max' => (int) (ReviewKind::tryFrom((string) $this->input('kind'))?->maxKilobytes() / 1024)]),
            'files.*.extensions' => __('This kind of file is not accepted here.'),
            'files.*.mimes' => __('This kind of file is not accepted here.'),
            'files.*.mimetypes' => __('This kind of file is not accepted here.'),
            'duration.max' => __('Videos must be 10 seconds or less.'),
        ];
    }
}
