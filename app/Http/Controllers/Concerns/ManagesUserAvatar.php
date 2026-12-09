<?php

namespace App\Http\Controllers\Concerns;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * The photo of a platform person's form (account manager, fulfilment
 * manager): an upload, one of the preset avatars, or none. Same rules as a
 * business's Team page.
 */
trait ManagesUserAvatar
{
    /**
     * @param  array<string, mixed>  $data  validated input
     */
    private function applyAvatar(Request $request, User $user, array $data): void
    {
        if ($request->hasFile('avatar')) {
            $this->deleteUploadedAvatar($user);

            $path = $request->file('avatar')->store('avatars', 'public');

            if ($path === false) {
                throw new RuntimeException('Failed to store the uploaded avatar.');
            }

            $user->avatar = $path;
        } elseif (! empty($data['avatar_preset'])) {
            $this->deleteUploadedAvatar($user);
            $user->avatar = 'assets/images/avatars/'.$data['avatar_preset'];
        } elseif ($request->boolean('remove_avatar') && $user->getRawOriginal('avatar')) {
            $this->deleteUploadedAvatar($user);
            $user->avatar = null;
        }
    }

    /** Preset avatars are shared files: only uploads are deleted. */
    private function deleteUploadedAvatar(User $user): void
    {
        $path = $user->getRawOriginal('avatar');

        if ($path && str_starts_with($path, 'avatars/')) {
            Storage::disk('public')->delete($path);
        }
    }

    /**
     * The preset avatars the form offers.
     *
     * @return Collection<int, string>
     */
    private function avatarOptions(): Collection
    {
        return collect(glob(public_path('assets/images/avatars/*.png')) ?: [])
            ->map(fn (string $path) => basename($path))
            ->sort(SORT_NATURAL)
            ->values();
    }
}
