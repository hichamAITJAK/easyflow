<?php

namespace App\Http\Controllers\Creatives;

use App\Enums\ContentRequestStatus;
use App\Enums\CreativeProductStatus;
use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\ContentRequest;
use App\Models\ContentRequestItem;
use App\Models\CreativeCommission;
use App\Models\CreativeProduct;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The creatives editor's screen: his products, his requests and what the
 * platform owes him. The super admin runs the module from the platform
 * (SuperAdmin\CreativeController).
 */
class CreativeController extends Controller
{
    public function index(Request $request): Response
    {
        return $this->editorPage($request->user());
    }

    private function editorPage(User $editor): Response
    {
        return Inertia::render('creatives/editor', [
            'products' => fn () => CreativeProduct::where('status', CreativeProductStatus::ACTIVE)
                ->whereHas('editors', fn ($q) => $q->whereKey($editor->id))
                ->orderBy('name')
                ->get()
                ->map(fn (CreativeProduct $p) => [
                    'id' => $p->id,
                    'name' => $p->name,
                    'kind' => $p->kind,
                    'links' => $p->links,
                    'description' => $p->description,
                    'works_count' => $p->works_count,
                    'last_push_at' => $p->last_push_at?->toIso8601String(),
                ])->values(),
            'requests' => fn () => ContentRequest::where('editor_id', $editor->id)
                ->with(['items', 'product:id,name,kind,links,status'])
                ->orderByDesc('created_at')
                ->get()
                ->map(fn (ContentRequest $r) => $this->requestPayload($r))
                ->values(),
            'commissions' => Inertia::defer(fn () => $this->editorCommissions($editor)),
            // The editor's screen names the person who reviews their work.
            'admin' => fn () => User::where('role', UserRole::SUPER_ADMIN)
                ->orderBy('id')
                ->value('name') ?? __('your admin'),
        ]);
    }

    /** @return array<string, mixed> */
    private function editorCommissions(User $editor): array
    {
        $entries = CreativeCommission::where('editor_id', $editor->id)
            ->with(['contentRequest:id,creative_product_id', 'contentRequest.product:id,name'])
            ->latest('created_at')
            ->get();

        $monthStart = Carbon::now()->startOfMonth();
        $isPaid = fn (CreativeCommission $e) => $e->paid_at !== null;

        return [
            'rows' => $entries->map(fn (CreativeCommission $e) => [
                'id' => $e->id,
                'product' => $e->contentRequest?->product?->name ?? '—',
                'label' => $e->description,
                'validated_at' => $e->created_at->toIso8601String(),
                'amount' => (int) round((float) $e->amount),
                'paid' => $isPaid($e),
            ])->values(),
            'pending' => (int) round((float) $entries->reject($isPaid)->sum('amount')),
            'paidThisMonth' => (int) round((float) $entries->filter(fn (CreativeCommission $e) => $e->paid_at?->greaterThanOrEqualTo($monthStart) ?? false)->sum('amount')),
            'countThisMonth' => $entries->filter(fn (CreativeCommission $e) => $e->created_at->greaterThanOrEqualTo($monthStart))->count(),
        ];
    }

    /** @return array<string, mixed> */
    private function requestPayload(ContentRequest $r): array
    {
        $when = match ($r->status) {
            ContentRequestStatus::RETURNED => $r->returned_at,
            ContentRequestStatus::EDITS => $r->edits_requested_at,
            ContentRequestStatus::VALIDATED => $r->validated_at,
            default => $r->created_at,
        };

        return [
            'id' => $r->id,
            'product' => [
                'id' => $r->product->id,
                'name' => $r->product->name,
                'kind' => $r->product->kind,
                'links_count' => count($r->product->links ?? []),
                'status' => $r->product->status->value,
            ],
            'editor' => $r->editor?->name ?? __('Deleted editor'),
            'editor_id' => $r->editor_id,
            'origin' => $r->origin,
            'status' => $r->status->value,
            'rev' => $r->rev,
            'when' => ($when ?? $r->created_at)->toIso8601String(),
            'admin_note' => $r->admin_note,
            'drive_url' => $r->drive_url,
            'editor_note' => $r->editor_note,
            'direction_points' => $r->direction_points ?? [],
            'items' => $this->items($r),
        ];
    }

    /** @return list<array{type: string, count: int, directions: array<int, string>}> */
    private function items(ContentRequest $r): array
    {
        return $r->items->map(fn (ContentRequestItem $i) => [
            'type' => $i->type,
            'count' => $i->count,
            'directions' => $i->directions ?? [],
        ])->values()->all();
    }
}
