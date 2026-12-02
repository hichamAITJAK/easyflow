<?php

namespace App\Services\Operations\Messages;

use App\Models\Message;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Saves the photo of a message on the private disk.
 *
 * A phone photo is far larger than a chat needs, so anything over
 * MAX_SIDE is shrunk before it is kept. The browser already shrinks
 * what it sends; this is the server making sure.
 */
class MessageImage
{
    /** The largest file accepted, in kilobytes. */
    public const MAX_KILOBYTES = 5120;

    /** The longest side kept, in pixels. */
    public const MAX_SIDE = 1600;

    public const EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

    /**
     * Above this many pixels the photo is kept as sent: decoding it would
     * need more memory than a shared host gives.
     */
    private const MAX_PIXELS = 25_000_000;

    private const TYPES = [
        IMAGETYPE_JPEG => ['jpg', 'image/jpeg'],
        IMAGETYPE_PNG => ['png', 'image/png'],
        IMAGETYPE_WEBP => ['webp', 'image/webp'],
    ];

    /**
     * @return array{image_path: string, image_mime: string, image_size: int, image_width: int, image_height: int}
     */
    public function store(UploadedFile $file, ?int $businessId): array
    {
        $info = @getimagesize($file->getRealPath());

        // Read from the file itself, not from its name: a renamed file is
        // not a photo.
        if ($info === false || ! isset(self::TYPES[$info[2]])) {
            throw ValidationException::withMessages(['image' => __('Only photos (JPG, PNG, WebP).')]);
        }

        [$width, $height, $type] = $info;
        [$extension, $mime] = self::TYPES[$type];

        // A random name: nothing about the sender or the order in the path.
        // A conversation of no business (super admin and account manager)
        // keeps its photos in a folder of its own.
        $folder = $businessId ?? 'platform';
        $path = "messages/{$folder}/".Str::uuid().'.'.$extension;
        $disk = Storage::disk(Message::DISK);

        $shrunk = max($width, $height) > self::MAX_SIDE ? $this->shrink($file->getRealPath(), $type, $width, $height) : null;

        if ($shrunk !== null) {
            $disk->put($path, $shrunk['bytes']);

            return [
                'image_path' => $path,
                'image_mime' => $mime,
                'image_size' => strlen($shrunk['bytes']),
                'image_width' => $shrunk['width'],
                'image_height' => $shrunk['height'],
            ];
        }

        $disk->putFileAs(dirname($path), $file, basename($path));

        return [
            'image_path' => $path,
            'image_mime' => $mime,
            'image_size' => (int) $file->getSize(),
            'image_width' => min($width, 65535),
            'image_height' => min($height, 65535),
        ];
    }

    /**
     * The photo scaled down to MAX_SIDE, or null when it cannot be done
     * here (no image library, or a photo too large to decode safely).
     *
     * @return array{bytes: string, width: int, height: int}|null
     */
    private function shrink(string $source, int $type, int $width, int $height): ?array
    {
        if (! function_exists('imagecreatetruecolor') || $width * $height > self::MAX_PIXELS) {
            return null;
        }

        $image = match ($type) {
            IMAGETYPE_JPEG => @imagecreatefromjpeg($source),
            IMAGETYPE_PNG => @imagecreatefrompng($source),
            IMAGETYPE_WEBP => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($source) : false,
            default => false,
        };

        if ($image === false) {
            return null;
        }

        // Re-encoding drops the "this side up" note a phone writes in the
        // file, so turn the pixels themselves first.
        if ($type === IMAGETYPE_JPEG) {
            $image = $this->upright($image, $source);
            $width = imagesx($image);
            $height = imagesy($image);
        }

        $ratio = self::MAX_SIDE / max($width, $height);
        $newWidth = max(1, (int) round($width * $ratio));
        $newHeight = max(1, (int) round($height * $ratio));

        $target = imagecreatetruecolor($newWidth, $newHeight);

        if ($type !== IMAGETYPE_JPEG) {
            imagealphablending($target, false);
            imagesavealpha($target, true);
        }

        imagecopyresampled($target, $image, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        ob_start();
        $written = match ($type) {
            IMAGETYPE_JPEG => imagejpeg($target, null, 84),
            IMAGETYPE_PNG => imagepng($target, null, 6),
            default => function_exists('imagewebp') && imagewebp($target, null, 84),
        };
        $bytes = (string) ob_get_clean();

        return $written && $bytes !== '' ? ['bytes' => $bytes, 'width' => $newWidth, 'height' => $newHeight] : null;
    }

    /**
     * @param  \GdImage  $image
     * @return \GdImage
     */
    private function upright($image, string $source)
    {
        if (! function_exists('exif_read_data')) {
            return $image;
        }

        $exif = @exif_read_data($source);
        $orientation = is_array($exif) ? (int) ($exif['Orientation'] ?? 1) : 1;

        $angle = match ($orientation) {
            3 => 180,
            6 => -90,
            8 => 90,
            default => 0,
        };

        if ($angle === 0) {
            return $image;
        }

        $turned = imagerotate($image, $angle, 0);

        return $turned === false ? $image : $turned;
    }
}
