<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Enums\ContentRequestStatus;
use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Http\Controllers\Concerns\ManagesUserAvatar;
use App\Http\Controllers\Controller;
use App\Http\Requests\SuperAdmin\SaveCreativeEditorRequest;
use App\Models\ContentRequest;
use App\Models\CreativeCommission;
use App\Models\User;
use App\Support\PhoneNumber;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Hash;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The super admin's creatives editors: platform people, in no business.
 * He adds them and gives them access; their pay and invoices are on
 * Creative commissions (CreativeCommissionController).
 */
class CreativeEditorController extends Controller
{
    use ManagesUserAvatar;

    public function index(): Response
    {
        $owed = $this->sums(paid: false);
        $paid = $this->sums(paid: true);

        $works = ContentRequest::where('status', ContentRequestStatus::VALIDATED)
            ->selectRaw('editor_id, count(*) as total')
            ->groupBy('editor_id')
            ->pluck('total', 'editor_id');

        $open = ContentRequest::where('status', '!=', ContentRequestStatus::VALIDATED)
            ->selectRaw('editor_id, count(*) as total')
            ->groupBy('editor_id')
            ->pluck('total', 'editor_id');

        $editors = User::where('role', UserRole::CREATIVES_EDITOR)
            ->withCount('creativeProducts')
            ->orderBy('name')
            ->get()
            ->map(fn (User $editor) => [
                ...$this->summary($editor),
                'products' => $editor->creative_products_count,
                'works' => (int) ($works[$editor->id] ?? 0),
                'open' => (int) ($open[$editor->id] ?? 0),
                'owed' => round((float) ($owed[$editor->id] ?? 0), 2),
                'paid' => round((float) ($paid[$editor->id] ?? 0), 2),
            ]);

        return Inertia::render('super-admin/creative-editors/index', [
            'editors' => $editors,
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('super-admin/creative-editors/form', [
            'editor' => null,
            'avatarOptions' => $this->avatarOptions(),
        ]);
    }

    public function store(SaveCreativeEditorRequest $request): RedirectResponse
    {
        $data = $request->validated();

        $editor = new User([
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => PhoneNumber::format($data['phone'] ?? null),
            'role' => UserRole::CREATIVES_EDITOR,
            'status' => $data['status'] ?? UserStatus::ACTIVE->value,
        ]);
        $editor->password = Hash::make($data['password']);
        $this->applyAvatar($request, $editor, $data);
        $editor->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Creatives editor created.')]);

        return to_route('super-admin.creative-editors.index');
    }

    /**
     * One editor's account. What he is paid lives on Creative commissions.
     */
    public function edit(User $editor): Response
    {
        $this->assertEditor($editor);

        return Inertia::render('super-admin/creative-editors/form', [
            'editor' => [
                ...$this->summary($editor),
                'phone' => $editor->phone,
                'avatar' => $editor->avatar,
            ],
            'avatarOptions' => $this->avatarOptions(),
        ]);
    }

    public function update(SaveCreativeEditorRequest $request, User $editor): RedirectResponse
    {
        $this->assertEditor($editor);
        $data = $request->validated();

        $editor->fill([
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => PhoneNumber::format($data['phone'] ?? null),
            'status' => $data['status'] ?? $editor->status,
        ]);

        if (! empty($data['password'])) {
            $editor->password = Hash::make($data['password']);
        }

        $this->applyAvatar($request, $editor, $data);
        $editor->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Creatives editor updated.')]);

        return to_route('super-admin.creative-editors.index');
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(User $editor): array
    {
        return [
            'id' => $editor->id,
            'name' => $editor->name,
            'email' => $editor->email,
            'status' => $editor->status->value,
            'avatar' => $editor->avatar,
            'last_login_at' => $editor->last_login_at?->toIso8601String(),
        ];
    }

    /**
     * What the platform owes, or has paid, each editor.
     *
     * @return Collection<int, mixed>
     */
    private function sums(bool $paid)
    {
        return CreativeCommission::query()
            ->when($paid, fn ($query) => $query->whereNotNull('paid_at'), fn ($query) => $query->whereNull('paid_at'))
            ->whereNotNull('editor_id')
            ->selectRaw('editor_id, sum(amount) as total')
            ->groupBy('editor_id')
            ->pluck('total', 'editor_id');
    }

    private function assertEditor(User $user): void
    {
        abort_unless($user->role === UserRole::CREATIVES_EDITOR, 404);
    }
}
