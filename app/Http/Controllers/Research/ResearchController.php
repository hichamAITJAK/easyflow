<?php

namespace App\Http\Controllers\Research;

use App\Enums\ResearchNotFoundReason;
use App\Enums\ResearchTaskStatus;
use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Http\Requests\Research\SaveResearchTaskRequest;
use App\Models\ResearchTask;
use App\Models\ResearchTaskComment;
use App\Models\ResearchTaskEvent;
use App\Models\ResearchTaskFile;
use App\Models\ResearchTaskItem;
use App\Models\User;
use App\Services\Operations\Research\ResearchService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Product research cards. The super admin writes them (super-admin.research.*)
 * and the fulfilment manager they are given to works them
 * (fulfilment-manager.research.*). Both share the board, the card page,
 * the checklist, the status and the comments (research.*).
 */
class ResearchController extends Controller
{
    public function __construct(private readonly ResearchService $research) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        $admin = $user->role === UserRole::SUPER_ADMIN;

        $assignee = $admin ? $request->integer('assignee') ?: null : null;

        $tasks = $this->research->visibleTo($user)
            ->when($assignee, fn ($q) => $q->where('assignee_id', $assignee))
            ->with(['assignee:id,name', 'images' => fn ($q) => $q->limit(1)])
            ->withCount([
                'items',
                'items as items_done_count' => fn ($q) => $q->whereNotNull('done_at'),
                'comments',
                'images',
            ])
            ->orderByRaw('due_on is null')
            ->orderBy('due_on')
            ->latest('id')
            ->get();

        return Inertia::render('super-admin/research/index', [
            'scope' => $admin ? null : 'fulfilment',
            'tasks' => $tasks->map(fn (ResearchTask $task) => [
                'id' => $task->id,
                'title' => $task->title,
                'kind' => $task->kind->value,
                'status' => $task->status->value,
                'due_on' => $task->due_on?->toDateString(),
                'assignee' => $task->assignee ? ['id' => $task->assignee->id, 'name' => $task->assignee->name] : null,
                'cover' => ($image = $task->images->first()) ? $this->fileUrl($image) : null,
                'notes' => $task->notes,
                'images_count' => (int) $task->images_count,
                'links_count' => count($task->links ?? []),
                'items_count' => (int) $task->items_count,
                'items_done_count' => (int) $task->items_done_count,
                'comments_count' => (int) $task->comments_count,
                'is_new' => $this->research->isNewFor($user, $task),
                'completed_at' => $task->completed_at?->toIso8601String(),
            ])->values(),
            'managers' => $admin ? $this->managers() : [],
            'filters' => ['assignee' => $assignee],
        ]);
    }

    public function show(Request $request, ResearchTask $task): Response
    {
        $user = $request->user();
        abort_unless($this->research->canSee($user, $task), 404);

        $task->load([
            'assignee:id,name',
            'creator:id,name',
            'images',
            'items.doneBy:id,name',
            'comments.author:id,name,role',
            'comments.files',
            'events.author:id,name',
        ]);
        $this->research->markSeen($user, $task);

        $admin = $user->role === UserRole::SUPER_ADMIN;

        $events = $task->events->map(fn (ResearchTaskEvent $event) => [
            'id' => $event->id,
            'type' => $event->type,
            'status' => $event->status,
            'at' => $event->created_at->toIso8601String(),
            'by' => $event->author ? ['id' => $event->author->id, 'name' => $event->author->name] : null,
            'mine' => $event->user_id === $user->id,
            'data' => $event->data ?? (object) [],
        ])->values();

        // Cards made before the timeline existed still open with their start.
        if (! $task->events->contains('type', 'created')) {
            $events->prepend([
                'id' => 0,
                'type' => 'created',
                'status' => null,
                'at' => $task->created_at->toIso8601String(),
                'by' => $task->creator ? ['id' => $task->creator->id, 'name' => $task->creator->name] : null,
                'mine' => $task->created_by === $user->id,
                'data' => (object) [],
            ]);
        }

        return Inertia::render('super-admin/research/show', [
            'scope' => $admin ? null : 'fulfilment',
            'task' => [
                'id' => $task->id,
                'title' => $task->title,
                'description' => $task->description,
                'notes' => $task->notes,
                'kind' => $task->kind->value,
                'status' => $task->status->value,
                'due_on' => $task->due_on?->toDateString(),
                'links' => $task->links ?? [],
                'assignee' => $task->assignee ? ['id' => $task->assignee->id, 'name' => $task->assignee->name] : null,
                'creator' => $task->creator ? ['id' => $task->creator->id, 'name' => $task->creator->name] : null,
                'created_at' => $task->created_at->toIso8601String(),
                'completed_at' => $task->completed_at?->toIso8601String(),
                'images' => $task->images->map(fn (ResearchTaskFile $file) => $this->presentFile($file))->values(),
                'result' => $task->status === ResearchTaskStatus::DONE ? [
                    'price' => $task->result_price !== null ? (float) $task->result_price : null,
                    'supplier' => $task->result_supplier,
                    'delivery_days' => $task->result_delivery_days,
                    'note' => $task->result_note,
                ] : null,
                'not_found' => $task->status === ResearchTaskStatus::NOT_FOUND ? [
                    'reason' => $task->not_found_reason?->value,
                    'details' => $task->not_found_details,
                ] : null,
                'events' => $events->values(),
                'items' => $task->items->map(fn (ResearchTaskItem $item) => [
                    'id' => $item->id,
                    'body' => $item->body,
                    'done' => $item->done_at !== null,
                    'done_at' => $item->done_at?->toIso8601String(),
                    'done_by' => $item->doneBy?->name,
                    'done_mine' => $item->done_by !== null && $item->done_by === $user->id,
                ])->values(),
                'comments' => $task->comments->map(fn (ResearchTaskComment $comment) => [
                    'id' => $comment->id,
                    'body' => $comment->body,
                    'created_at' => $comment->created_at->toIso8601String(),
                    'edited' => $comment->edited_at !== null,
                    'mine' => $comment->user_id === $user->id,
                    'can_edit' => $comment->user_id === $user->id,
                    'can_delete' => $comment->user_id === $user->id || $admin,
                    'author' => $comment->author ? [
                        'id' => $comment->author->id,
                        'name' => $comment->author->name,
                        'role' => $comment->author->role->value,
                    ] : null,
                    'files' => $comment->files->map(fn (ResearchTaskFile $file) => $this->presentFile($file))->values(),
                ])->values(),
            ],
            'canEdit' => $admin,
            'managers' => $admin ? $this->managers() : [],
        ]);
    }

    public function store(SaveResearchTaskRequest $request): RedirectResponse
    {
        $task = $this->research->create($request->user(), $request->validated(), $request->file('images', []));

        Inertia::flash('toast', ['type' => 'success', 'message' => __('":name" sent to :person.', [
            'name' => $task->title,
            'person' => $task->assignee->name,
        ])]);

        return back();
    }

    public function update(SaveResearchTaskRequest $request, ResearchTask $task): RedirectResponse
    {
        $this->research->update(
            $task,
            $request->user(),
            $request->validated(),
            $request->file('images', []),
            array_map('intval', $request->validated('remove_image_ids') ?? []),
        );

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Research updated.')]);

        return back();
    }

    public function destroy(ResearchTask $task): RedirectResponse
    {
        $this->research->delete($task);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Research deleted.')]);

        return redirect()->route('super-admin.research.index');
    }

    public function status(Request $request, ResearchTask $task): RedirectResponse
    {
        abort_unless($this->research->canSee($request->user(), $task), 404);

        $data = $request->validate([
            'status' => ['required', Rule::enum(ResearchTaskStatus::class)],
            'price' => ['nullable', 'numeric', 'min:0', 'max:1000000'],
            'supplier' => ['nullable', 'string', 'max:255'],
            'delivery_days' => ['nullable', 'integer', 'min:0', 'max:365'],
            'note' => ['nullable', 'string', 'max:2000'],
            'tick_all' => ['boolean'],
            'reason' => ['nullable', 'required_if:status,'.ResearchTaskStatus::NOT_FOUND->value, Rule::enum(ResearchNotFoundReason::class)],
            'details' => ['nullable', 'string', 'max:2000'],
        ]);

        $status = ResearchTaskStatus::from($data['status']);
        $this->research->setStatus($task, $request->user(), $status, [
            'price' => $data['price'] ?? null,
            'supplier' => $data['supplier'] ?? null,
            'delivery_days' => $data['delivery_days'] ?? null,
            'note' => $data['note'] ?? null,
            'tick_all' => (bool) ($data['tick_all'] ?? false),
            'reason' => $data['reason'] ?? null,
            'details' => $data['details'] ?? null,
        ]);

        return back();
    }

    public function toggleItem(Request $request, ResearchTask $task, ResearchTaskItem $item): RedirectResponse
    {
        abort_unless($this->research->canSee($request->user(), $task), 404);

        $this->research->toggleItem($task, $item, $request->user());

        return back();
    }

    public function comment(Request $request, ResearchTask $task): RedirectResponse
    {
        abort_unless($this->research->canSee($request->user(), $task), 404);

        $data = $request->validate([
            'body' => ['nullable', 'string', 'max:5000', 'required_without:images'],
            'images' => ['nullable', 'array', 'max:4'],
            'images.*' => ['image', 'mimes:jpg,jpeg,png,webp,gif', 'max:8192'],
        ]);

        $this->research->comment($task, $request->user(), $data['body'] ?? null, $request->file('images', []));

        return back();
    }

    /** Only the one who wrote it changes a comment. */
    public function updateComment(Request $request, ResearchTask $task, ResearchTaskComment $comment): RedirectResponse
    {
        $user = $request->user();
        abort_unless($this->research->canSee($user, $task) && $comment->research_task_id === $task->id, 404);
        abort_unless($comment->user_id === $user->id, 403);

        $data = $request->validate([
            'body' => [$comment->files()->exists() ? 'nullable' : 'required', 'string', 'max:5000'],
        ]);

        $this->research->editComment($comment, $user, $data['body'] ?? null);

        return back();
    }

    /** The one who wrote it, or the super admin, removes a comment. */
    public function destroyComment(Request $request, ResearchTask $task, ResearchTaskComment $comment): RedirectResponse
    {
        $user = $request->user();
        abort_unless($this->research->canSee($user, $task) && $comment->research_task_id === $task->id, 404);
        abort_unless($comment->user_id === $user->id || $user->role === UserRole::SUPER_ADMIN, 403);

        $this->research->deleteComment($comment);

        return back();
    }

    /** One image, to the card's people only. */
    public function file(Request $request, ResearchTaskFile $file): BinaryFileResponse
    {
        $task = $file->task;
        abort_unless($task !== null && $this->research->canSee($request->user(), $task), 404);

        $disk = Storage::disk(ResearchTaskFile::DISK);
        abort_unless($disk->exists($file->path), 404);

        $headers = [
            'Content-Type' => $file->mime_type ?: 'application/octet-stream',
            'Cache-Control' => 'private, max-age=86400',
        ];

        if ($request->boolean('download')) {
            return response()->download($disk->path($file->path), $file->original_name, $headers);
        }

        return response()->file($disk->path($file->path), $headers);
    }

    /** @return array{id: int, name: string, url: string} */
    private function presentFile(ResearchTaskFile $file): array
    {
        return ['id' => $file->id, 'name' => $file->original_name, 'url' => $this->fileUrl($file)];
    }

    private function fileUrl(ResearchTaskFile $file): string
    {
        return route('research.files.show', $file);
    }

    /**
     * The fulfilment managers a card can be given to, with how many
     * businesses each holds (to tell them apart in the form).
     *
     * @return array<int, array{id: int, name: string, businesses: int}>
     */
    private function managers(): array
    {
        return User::query()
            ->where('role', UserRole::FULFILMENT_MANAGER)
            ->withCount('fulfilmentBusinesses')
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'businesses' => (int) $user->fulfilment_businesses_count,
            ])
            ->all();
    }
}
