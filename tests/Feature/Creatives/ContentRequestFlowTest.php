<?php

use App\Enums\ContentRequestStatus;
use App\Enums\CreativeProductStatus;
use App\Models\CommissionLedgerEntry;
use App\Models\ContentRequest;
use App\Models\CreativeCommission;
use App\Models\CreativeProduct;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Inertia;

uses(RefreshDatabase::class);

function creativesSetup(): array
{
    // The super admin runs Creatives from the platform; editors belong to
    // no business.
    $admin = superAdmin();
    $editor = User::factory()->creativesEditor()->create(['name' => 'Walid E.']);
    $other = User::factory()->creativesEditor()->create(['name' => 'Imane C.']);

    return [$admin, $editor, $other];
}

/** Commissions are a deferred prop: the browser asks for them in a partial reload. */
function creativesPartial(string $component, array $only): array
{
    return [
        'X-Inertia' => 'true',
        'X-Inertia-Version' => (string) Inertia::getVersion(),
        'X-Inertia-Partial-Component' => $component,
        'X-Inertia-Partial-Data' => implode(',', $only),
    ];
}

test('the super admin creates a product and orders content: one sent row per editor', function () {
    [$admin, $editor, $other] = creativesSetup();

    $this->actingAs($admin)->post(route('super-admin.creatives.products.store'), [
        'name' => 'Neck Cloud Pillow',
        'kind' => 'single',
        'links' => ['https://trenchies.ma/products/neck-cloud'],
        'description' => 'Neck pain relief angle',
        'editor_ids' => [$editor->id],
    ])->assertSessionHasNoErrors();

    $product = CreativeProduct::withoutGlobalScopes()->firstOrFail();
    expect($product->status)->toBe(CreativeProductStatus::TESTING)
        ->and($product->editors()->pluck('users.id')->all())->toBe([$editor->id]);

    $this->actingAs($admin)->post(route('super-admin.creatives.requests.store'), [
        'product_id' => $product->id,
        'editor_ids' => [$editor->id, $other->id],
        'items' => [
            ['type' => 'video', 'count' => 2, 'directions' => ['Darija hook', '']],
            ['type' => 'static', 'count' => 1, 'directions' => []],
        ],
        'note' => 'Push the pain angle',
    ])->assertSessionHasNoErrors();

    $requests = ContentRequest::withoutGlobalScopes()->get();
    expect($requests)->toHaveCount(2)
        ->and($requests->pluck('status')->unique()->all())->toBe([ContentRequestStatus::SENT])
        ->and($requests->first()->items()->count())->toBe(2)
        ->and($requests->first()->items()->where('type', 'video')->first()->directions)->toBe(['Darija hook', '']);

    // Admin page lists the product and the two queue rows.
    $this->actingAs($admin)->get(route('super-admin.creatives.index'))
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/creatives/index')
            ->has('products', 1)
            ->has('queue', 2)
            ->has('editors', 2)
            ->where('queue.0.status', 'sent'));

    // A non-editor cannot be assigned; a foreign editor neither.
    $this->actingAs($admin)->post(route('super-admin.creatives.requests.store'), [
        'product_id' => $product->id,
        'editor_ids' => [$admin->id],
        'items' => [['type' => 'video', 'count' => 1]],
    ])->assertSessionHasErrors('editor_ids.0');
});

test('the queue state machine: push → edits → resubmit → validate writes the pay row', function () {
    [$admin, $editor] = creativesSetup();
    $product = CreativeProduct::create([
        'name' => 'Posture Pro', 'kind' => 'single',
        'links' => ['https://x.ma/p'], 'status' => CreativeProductStatus::ACTIVE,
    ]);
    $product->editors()->attach($editor->id);

    $this->actingAs($admin)->post(route('super-admin.creatives.requests.store'), [
        'product_id' => $product->id, 'editor_ids' => [$editor->id],
        'items' => [['type' => 'video', 'count' => 4]],
    ]);
    $request = ContentRequest::withoutGlobalScopes()->firstOrFail();

    // Admin may edit and the editor may not push without a link.
    $this->actingAs($admin)->put(route('super-admin.creatives.requests.update', $request), [
        'items' => [['type' => 'video', 'count' => 3, 'directions' => ['a', 'b', 'c']]], 'note' => 'edited',
    ])->assertSessionHasNoErrors();
    expect($request->fresh()->items()->first()->count)->toBe(3)->and($request->fresh()->rev)->toBe(1);

    $this->actingAs($editor)->post(route('creatives.requests.push', $request), ['note' => 'done'])
        ->assertSessionHasErrors('drive_url');

    $this->actingAs($editor)->post(route('creatives.requests.push', $request), [
        'drive_url' => 'https://drive.google.com/x', 'note' => 'First batch',
    ])->assertSessionHasNoErrors();
    expect($request->fresh()->status)->toBe(ContentRequestStatus::RETURNED);

    // Once returned, the admin can no longer edit or cancel it.
    $this->actingAs($admin)->delete(route('super-admin.creatives.requests.destroy', $request))->assertForbidden();

    // Request edits: rev bumps, points stored, editor resubmits without a rev change.
    $this->actingAs($admin)->post(route('super-admin.creatives.requests.edits', $request), ['points' => ['logo too small', ' ']])
        ->assertSessionHasNoErrors();
    $request->refresh();
    expect($request->status)->toBe(ContentRequestStatus::EDITS)
        ->and($request->rev)->toBe(2)
        ->and($request->direction_points)->toBe(['logo too small']);

    $this->actingAs($editor)->post(route('creatives.requests.push', $request), ['drive_url' => 'https://drive.google.com/v2'])
        ->assertSessionHasNoErrors();
    expect($request->fresh()->rev)->toBe(2)->and($request->fresh()->status)->toBe(ContentRequestStatus::RETURNED);

    // Validate: ledger row, product counters, history on the page.
    $this->actingAs($admin)->post(route('super-admin.creatives.requests.validate', $request), ['amount_mad' => 150])
        ->assertSessionHasNoErrors();

    $entry = CreativeCommission::where('content_request_id', $request->id)->firstOrFail();
    expect($entry->editor_id)->toBe($editor->id)
        ->and($entry->paid_at)->toBeNull()
        ->and((float) $entry->amount)->toBe(150.0)
        ->and($entry->description)->toBe('Posture Pro · Videos ×3')
        ->and($product->fresh()->works_count)->toBe(3)
        ->and($product->fresh()->last_push_at)->not->toBeNull();

    $this->actingAs($admin)->get(route('super-admin.creatives.index'))
        ->assertInertia(fn ($page) => $page
            ->has('queue', 0)
            ->where('products.0.history.0.amount', 150)
            ->missing('commissions'));

    $this->actingAs($admin)->get(route('super-admin.creatives.index'), creativesPartial('super-admin/creatives/index', ['commissions']))
        ->assertOk()
        ->assertJsonPath('props.commissions.pending', 150)
        ->assertJsonPath('props.commissions.rows.0.label', 'Posture Pro · Videos ×3')
        ->assertJsonMissingPath('props.queue');

    // The platform pays it: it shows on the editor's own Creatives screen,
    // never in a business's commission ledger.
    $this->actingAs($editor)->get(route('creatives.index'), creativesPartial('creatives/editor', ['commissions']))
        ->assertOk()
        ->assertJsonPath('props.commissions.pending', 150)
        ->assertJsonPath('props.commissions.rows.0.label', 'Posture Pro · Videos ×3');
    expect(CommissionLedgerEntry::withoutGlobalScopes()->count())->toBe(0);

    // Validating twice is refused.
    $this->actingAs($admin)->post(route('super-admin.creatives.requests.validate', $request), ['amount_mad' => 1])->assertForbidden();
});

test('editors only see their own requests and self-push active products they are assigned to', function () {
    [$admin, $editor, $other] = creativesSetup();
    $active = CreativeProduct::create(['name' => 'Active', 'kind' => 'single', 'links' => ['https://x.ma/a'], 'status' => CreativeProductStatus::ACTIVE]);
    $testing = CreativeProduct::create(['name' => 'Testing', 'kind' => 'single', 'links' => ['https://x.ma/t'], 'status' => CreativeProductStatus::TESTING]);
    $active->editors()->attach($editor->id);
    $testing->editors()->attach($editor->id);

    $this->actingAs($admin)->post(route('super-admin.creatives.requests.store'), [
        'product_id' => $testing->id, 'editor_ids' => [$other->id], 'items' => [['type' => 'static', 'count' => 2]],
    ]);
    $othersRequest = ContentRequest::withoutGlobalScopes()->firstOrFail();

    $this->actingAs($editor)->get(route('creatives.index'))
        ->assertInertia(fn ($page) => $page
            ->component('creatives/editor')
            ->has('products', 1)
            ->where('products.0.name', 'Active')
            ->has('requests', 0));

    $this->actingAs($editor)->post(route('creatives.requests.push', $othersRequest), ['drive_url' => 'https://d.com/x'])->assertForbidden();

    $this->actingAs($editor)->post(route('creatives.pushes.store'), [
        'product_id' => $testing->id, 'items' => [['type' => 'video', 'count' => 2]], 'drive_url' => 'https://d.com/y',
    ])->assertStatus(422);

    $this->actingAs($editor)->post(route('creatives.pushes.store'), [
        'product_id' => $active->id, 'items' => [['type' => 'video', 'count' => 2]], 'drive_url' => 'https://d.com/y', 'note' => 'daily',
    ])->assertSessionHasNoErrors();

    $push = ContentRequest::withoutGlobalScopes()->where('origin', 'editor')->firstOrFail();
    expect($push->status)->toBe(ContentRequestStatus::RETURNED)->and($push->editor_id)->toBe($editor->id);

    // Lifecycle: archive, retest, reactivate — admin only.
    $this->actingAs($admin)->put(route('super-admin.creatives.products.status', $active), ['status' => 'inactive'])->assertSessionHasNoErrors();
    expect($active->fresh()->status)->toBe(CreativeProductStatus::INACTIVE);
    $this->actingAs($editor)->put(route('super-admin.creatives.products.status', $active), ['status' => 'active'])->assertForbidden();
});

test('the super admin marks a creative pay row paid from the Creatives tab', function () {
    [$admin, $editor] = creativesSetup();
    $product = CreativeProduct::create(['name' => 'P', 'kind' => 'single', 'links' => ['https://x.ma/p'], 'status' => CreativeProductStatus::ACTIVE]);
    $product->editors()->attach($editor->id);

    $this->actingAs($editor)->post(route('creatives.pushes.store'), [
        'product_id' => $product->id, 'items' => [['type' => 'static', 'count' => 2]], 'drive_url' => 'https://d.com/z',
    ]);
    $request = ContentRequest::withoutGlobalScopes()->firstOrFail();

    // Edits may be requested with no points at all, like the preview allows.
    $this->actingAs($admin)->post(route('super-admin.creatives.requests.edits', $request), [])->assertSessionHasNoErrors();
    $this->actingAs($editor)->post(route('creatives.requests.push', $request), ['drive_url' => 'https://d.com/z2']);

    $this->actingAs($admin)->post(route('super-admin.creatives.requests.validate', $request), ['amount_mad' => 80]);
    $entry = CreativeCommission::where('content_request_id', $request->id)->firstOrFail();

    $this->actingAs($admin)->put(route('super-admin.creatives.commissions.pay', $entry))->assertSessionHasNoErrors();
    // Paid through its own invoice, paid at once.
    expect($entry->fresh()->paid_at)->not->toBeNull()
        ->and($entry->fresh()->invoice->status)->toBe('paid')
        ->and((float) $entry->fresh()->invoice->total_amount)->toBe(80.0);

    $this->actingAs($admin)->put(route('super-admin.creatives.commissions.pay', $entry))->assertStatus(422);
    $this->actingAs($editor)->put(route('super-admin.creatives.commissions.pay', $entry))->assertForbidden();

    $this->actingAs($admin)->get(route('super-admin.creatives.index'), creativesPartial('super-admin/creatives/index', ['commissions']))
        ->assertOk()
        ->assertJsonPath('props.commissions.rows.0.paid', true)
        ->assertJsonPath('props.commissions.rows.0.invoice_number', $entry->fresh()->invoice->invoice_number)
        ->assertJsonPath('props.commissions.pending', 0);
});
