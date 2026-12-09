<?php

namespace App\Services\Operations\Research;

use App\Enums\ResearchNotFoundReason;
use App\Enums\ResearchTaskStatus;
use App\Enums\UserRole;
use App\Models\ResearchTask;
use App\Models\ResearchTaskComment;
use App\Models\ResearchTaskFile;
use App\Models\ResearchTaskItem;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Product research: the super admin gives a fulfilment manager a product
 * to find, to test it or to make a sample. Every write goes through here,
 * and stamps the card's activity so the other side sees it as new.
 *
 * Who sees a card: the super admin (every card) and the fulfilment
 * manager it is given to. Nobody else.
 */
class ResearchService
{
    public function canSee(User $user, ResearchTask $task): bool
    {
        return $user->role === UserRole::SUPER_ADMIN
            || ($user->role === UserRole::FULFILMENT_MANAGER && $task->assignee_id === $user->id);
    }

    /**
     * The cards this person sees.
     *
     * @return Builder<ResearchTask>
     */
    public function visibleTo(User $user): Builder
    {
        $query = ResearchTask::query();

        return $user->role === UserRole::SUPER_ADMIN
            ? $query
            : $query->where('assignee_id', $user->id);
    }

    /**
     * Cards with something new for this person: changed by the other side
     * since he last opened them. For the count in the menu.
     */
    public function waitingFor(User $user): int
    {
        $seen = $this->seenColumn($user);

        return $this->visibleTo($user)
            ->whereNotNull('activity_at')
            ->where(fn (Builder $q) => $q->whereNull('activity_by')->orWhere('activity_by', '!=', $user->id))
            ->whereNull($seen)
            ->count();
    }

    public function isNewFor(User $user, ResearchTask $task): bool
    {
        if ($task->activity_at === null || $task->activity_by === $user->id) {
            return false;
        }

        return $task->{$this->seenColumn($user)} === null;
    }

    public function markSeen(User $user, ResearchTask $task): void
    {
        $task->forceFill([$this->seenColumn($user) => now()])->saveQuietly();
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<int, UploadedFile>  $images
     */
    public function create(User $by, array $data, array $images = []): ResearchTask
    {
        return $this->withFiles(function (array &$stored) use ($by, $data, $images) {
            $task = ResearchTask::create([
                ...$this->brief($data),
                'status' => ResearchTaskStatus::TODO,
                'created_by' => $by->id,
            ]);

            $this->syncItems($task, $data['items'] ?? []);
            $created = $this->storeImages($task, $images, null, $stored);
            $this->orderImages($task, $data['image_order'] ?? [], $created);
            $this->record($task, $by, 'created');
            $this->touchActivity($task, $by);

            return $task;
        });
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<int, UploadedFile>  $images  new images
     * @param  array<int, int>  $removeImageIds
     */
    public function update(ResearchTask $task, User $by, array $data, array $images = [], array $removeImageIds = []): ResearchTask
    {
        $removed = [];

        $task = $this->withFiles(function (array &$stored) use ($task, $by, $data, $images, $removeImageIds, &$removed) {
            $task->update($this->brief($data));
            $this->syncItems($task, $data['items'] ?? []);

            $gone = $task->images()->whereKey($removeImageIds)->get();
            $removed = $gone->pluck('path')->all();
            ResearchTaskFile::whereKey($gone->modelKeys())->delete();

            $created = $this->storeImages($task, $images, null, $stored);
            $this->orderImages($task, $data['image_order'] ?? [], $created);
            $this->touchActivity($task, $by);

            return $task;
        });

        // Only once the rows are gone for good.
        Storage::disk(ResearchTaskFile::DISK)->delete($removed);

        return $task;
    }

    public function delete(ResearchTask $task): void
    {
        $paths = $task->files()->pluck('path')->all();

        $task->delete();
        Storage::disk(ResearchTaskFile::DISK)->delete($paths);
    }

    /**
     * Moves a card. Found carries what was found (price, supplier,
     * delivery days, note; all optional) and may tick every step left; not
     * found carries why. Leaving a finished status reopens the card and
     * forgets its outcome. Each move is written to the card's timeline.
     *
     * @param  array{price?: float|int|string|null, supplier?: string|null, delivery_days?: int|string|null, note?: string|null, tick_all?: bool, reason?: ResearchNotFoundReason|string|null, details?: string|null}  $outcome
     */
    public function setStatus(ResearchTask $task, User $by, ResearchTaskStatus $status, array $outcome = []): void
    {
        if ($task->status === $status) {
            return;
        }

        $reopened = $task->status->isFinished() && ! $status->isFinished();

        DB::transaction(function () use ($task, $by, $status, $outcome, $reopened) {
            $result = $status === ResearchTaskStatus::DONE ? [
                'result_price' => filled($outcome['price'] ?? null) ? round((float) $outcome['price'], 2) : null,
                'result_supplier' => $this->clean($outcome['supplier'] ?? null),
                'result_delivery_days' => filled($outcome['delivery_days'] ?? null) ? (int) $outcome['delivery_days'] : null,
                'result_note' => $this->clean($outcome['note'] ?? null),
            ] : ['result_price' => null, 'result_supplier' => null, 'result_delivery_days' => null, 'result_note' => null];

            $reason = $outcome['reason'] ?? null;
            $missing = $status === ResearchTaskStatus::NOT_FOUND ? [
                'not_found_reason' => $reason instanceof ResearchNotFoundReason ? $reason : ResearchNotFoundReason::tryFrom((string) $reason),
                'not_found_details' => $this->clean($outcome['details'] ?? null),
            ] : ['not_found_reason' => null, 'not_found_details' => null];

            if ($status === ResearchTaskStatus::DONE && ($outcome['tick_all'] ?? false)) {
                $task->items()->whereNull('done_at')->update(['done_at' => now(), 'done_by' => $by->id]);
            }

            $task->update([
                'status' => $status,
                'completed_at' => $status->isFinished() ? now() : null,
                ...$result,
                ...$missing,
            ]);

            $this->record($task, $by, match (true) {
                $status === ResearchTaskStatus::DONE => 'found',
                $status === ResearchTaskStatus::NOT_FOUND => 'not_found',
                $reopened => 'reopened',
                default => 'status',
            }, $status, match ($status) {
                ResearchTaskStatus::DONE => array_filter([
                    'price' => $result['result_price'],
                    'supplier' => $result['result_supplier'],
                    'delivery_days' => $result['result_delivery_days'],
                    'note' => $result['result_note'],
                ], fn ($value) => $value !== null),
                ResearchTaskStatus::NOT_FOUND => array_filter([
                    'reason' => $missing['not_found_reason']?->value,
                    'details' => $missing['not_found_details'],
                ], fn ($value) => $value !== null),
                default => null,
            });

            $this->touchActivity($task, $by);
        });
    }

    /** Ticks a checklist line, or unticks it. */
    public function toggleItem(ResearchTask $task, ResearchTaskItem $item, User $by): void
    {
        abort_unless($item->research_task_id === $task->id, 404);

        $item->update($item->done_at === null
            ? ['done_at' => now(), 'done_by' => $by->id]
            : ['done_at' => null, 'done_by' => null]);

        // Starting the list starts the card.
        if ($task->status === ResearchTaskStatus::TODO && $item->done_at !== null) {
            $task->update(['status' => ResearchTaskStatus::IN_PROGRESS]);
            $this->record($task, $by, 'status', ResearchTaskStatus::IN_PROGRESS);
        }

        $this->touchActivity($task, $by);
    }

    /** @param  array<int, UploadedFile>  $images */
    public function comment(ResearchTask $task, User $by, ?string $body, array $images = []): ResearchTaskComment
    {
        return $this->withFiles(function (array &$stored) use ($task, $by, $body, $images) {
            $comment = $task->comments()->create([
                'user_id' => $by->id,
                'body' => filled($body) ? trim((string) $body) : null,
            ]);

            $this->storeImages($task, $images, $comment, $stored);
            $this->touchActivity($task, $by);

            return $comment;
        });
    }

    /** The author changes his comment's text. */
    public function editComment(ResearchTaskComment $comment, User $by, ?string $body): void
    {
        $comment->update([
            'body' => $this->clean($body),
            'edited_at' => now(),
        ]);

        if ($comment->task !== null) {
            $this->touchActivity($comment->task, $by);
        }
    }

    /** Removes a comment for everyone, with its photos. */
    public function deleteComment(ResearchTaskComment $comment): void
    {
        $paths = $comment->files()->pluck('path')->all();

        $comment->delete();
        Storage::disk(ResearchTaskFile::DISK)->delete($paths);
    }

    /**
     * Writes one line of the card's timeline.
     *
     * @param  array<string, mixed>|null  $data
     */
    private function record(ResearchTask $task, User $by, string $type, ?ResearchTaskStatus $status = null, ?array $data = null): void
    {
        $task->events()->create([
            'user_id' => $by->id,
            'type' => $type,
            'status' => $status?->value,
            'data' => $data ?: null,
            'created_at' => now(),
        ]);
    }

    private function clean(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /**
     * The other side sees the card as new (its mark is cleared until it
     * opens the card); the one who acted does not.
     */
    private function touchActivity(ResearchTask $task, User $by): void
    {
        $mine = $this->seenColumn($by);

        $task->forceFill([
            'activity_at' => now(),
            'activity_by' => $by->id,
            $mine => now(),
            ($mine === 'admin_seen_at' ? 'assignee_seen_at' : 'admin_seen_at') => null,
        ])->saveQuietly();
    }

    private function seenColumn(User $user): string
    {
        return $user->role === UserRole::SUPER_ADMIN ? 'admin_seen_at' : 'assignee_seen_at';
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function brief(array $data): array
    {
        $given = is_array($data['links'] ?? null) ? $data['links'] : [];
        $links = collect($given)
            ->map(fn ($link) => trim((string) $link))
            ->filter()
            ->values()
            ->all();

        return [
            'title' => trim((string) $data['title']),
            'description' => filled($data['description'] ?? null) ? trim((string) $data['description']) : null,
            'notes' => filled($data['notes'] ?? null) ? trim((string) $data['notes']) : null,
            'kind' => $data['kind'],
            'due_on' => $data['due_on'] ?? null,
            'links' => $links,
            'assignee_id' => $data['assignee_id'],
        ];
    }

    /**
     * Keeps the lines that come back (by id, ticks kept), adds the new
     * ones, drops the rest. The order is the order given.
     *
     * @param  array<int, array{id?: int|null, body?: string|null}>  $items
     */
    private function syncItems(ResearchTask $task, array $items): void
    {
        $existing = $task->items()->get()->keyBy('id');
        $kept = [];

        foreach (array_values($items) as $position => $item) {
            $body = trim((string) ($item['body'] ?? ''));

            if ($body === '') {
                continue;
            }

            $current = isset($item['id']) ? $existing->get((int) $item['id']) : null;

            if ($current !== null) {
                $current->update(['body' => $body, 'position' => $position]);
                $kept[] = $current->id;
            } else {
                $kept[] = $task->items()->create(['body' => $body, 'position' => $position])->id;
            }
        }

        $task->items()->whereKeyNot($kept)->delete();
    }

    /**
     * Puts the card's images in the order given (the first is the cover).
     * Images the order does not name keep their place after those it does.
     *
     * @param  array<int, string>  $order  "e:<id>" saved image, "n:<index>" new one
     * @param  array<int, ResearchTaskFile>  $created  the new images, by index
     */
    private function orderImages(ResearchTask $task, array $order, array $created): void
    {
        if ($order === []) {
            return;
        }

        $images = $task->images()->get()->keyBy('id');
        $ids = [];

        foreach ($order as $token) {
            [$kind, $value] = explode(':', (string) $token, 2) + [1 => ''];
            $id = $kind === 'n' ? ($created[(int) $value]->id ?? null) : (int) $value;

            if ($id !== null && $images->has($id) && ! in_array($id, $ids, true)) {
                $ids[] = $id;
            }
        }

        $rest = $images->keys()->diff($ids)->values()->all();

        foreach ([...$ids, ...$rest] as $position => $id) {
            $images[$id]->update(['position' => $position + 1]);
        }
    }

    /**
     * @param  array<int, UploadedFile>  $images
     * @param  array<int, string>  $stored  paths written, to clean up on failure
     * @return array<int, ResearchTaskFile> the new rows, in the order given
     */
    private function storeImages(ResearchTask $task, array $images, ?ResearchTaskComment $comment, array &$stored): array
    {
        $created = [];

        $position = (int) $task->files()->where('research_task_comment_id', $comment?->id)->max('position');

        foreach ($images as $image) {
            // A random name: the file's own name says nothing we need.
            $path = $image->storeAs(
                "research/{$task->id}",
                Str::uuid().'.'.strtolower($image->getClientOriginalExtension()),
                ResearchTaskFile::DISK,
            );
            $stored[] = (string) $path;

            $created[] = $task->files()->create([
                'research_task_comment_id' => $comment?->id,
                'path' => $path,
                'original_name' => Str::limit($image->getClientOriginalName(), 200, ''),
                'mime_type' => $image->getMimeType(),
                'size' => (int) $image->getSize(),
                'position' => ++$position,
            ]);
        }

        return $created;
    }

    /**
     * Runs the write in a transaction; when it fails, the files it already
     * wrote are deleted too.
     *
     * @template T
     *
     * @param  callable(array<int, string>&): T  $write
     * @return T
     */
    private function withFiles(callable $write): mixed
    {
        $stored = [];

        try {
            return DB::transaction(function () use ($write, &$stored) {
                return $write($stored);
            });
        } catch (\Throwable $exception) {
            Storage::disk(ResearchTaskFile::DISK)->delete($stored);

            throw $exception;
        }
    }
}
