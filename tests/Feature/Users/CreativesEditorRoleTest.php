<?php

use App\Enums\ContentRequestStatus;
use App\Enums\CreativeProductStatus;
use App\Enums\UserRole;
use App\Models\CommissionLedgerEntry;
use App\Models\ContentRequest;
use App\Models\CreativeCommission;
use App\Models\CreativeInvoice;
use App\Models\CreativeProduct;
use App\Models\User;
use App\Services\Creatives\CreativePayService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

test('the super admin adds a creatives editor on the platform: he belongs to no business', function () {
    Storage::fake('public');
    $owner = superAdmin();

    $this->actingAs($owner)->get(route('super-admin.creative-editors.create'))->assertOk()
        ->assertInertia(fn ($page) => $page->component('super-admin/creative-editors/form')->where('editor', null)->has('avatarOptions'));

    $this->actingAs($owner)->post(route('super-admin.creative-editors.store'), [
        'name' => 'Edit Or',
        'email' => 'editor@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'avatar' => UploadedFile::fake()->image('me.png'),
    ])->assertSessionHasNoErrors()->assertRedirect(route('super-admin.creative-editors.index'));

    $editor = User::where('email', 'editor@example.com')->firstOrFail();
    expect($editor->role)->toBe(UserRole::CREATIVES_EDITOR)
        ->and($editor->getRawOriginal('avatar'))->toStartWith('avatars/')
        ->and($editor->business_id)->toBeNull()
        ->and($editor->getRawOriginal('business_id'))->toBeNull();

    $this->actingAs($owner)->patch(route('super-admin.creative-editors.update', $editor), [
        'name' => 'Edit Or Two',
        'email' => 'editor@example.com',
        'status' => 'disabled',
        'remove_avatar' => '1',
    ])->assertSessionHasNoErrors();

    expect($editor->fresh()->name)->toBe('Edit Or Two')
        ->and($editor->fresh()->status->value)->toBe('disabled')
        ->and($editor->fresh()->getRawOriginal('avatar'))->toBeNull();
    Storage::disk('public')->assertMissing($editor->getRawOriginal('avatar'));

    $this->actingAs($owner)->get(route('super-admin.creative-editors.index'))
        ->assertInertia(fn ($page) => $page->has('editors', 1)->where('editors.0.id', $editor->id));

    // Only creatives editors are reached through these pages.
    $agent = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT]);
    $this->actingAs($owner)->get(route('super-admin.creative-editors.edit', $agent))->assertNotFound();
});

test('even a business_id given to an editor is dropped', function () {
    $business = makeBusinessUser()->business_id;
    $editor = User::factory()->creativesEditor()->create(['business_id' => $business]);

    expect($editor->fresh()->getRawOriginal('business_id'))->toBeNull();
});

test('the super admin invoices and pays editors like a business pays its agents', function () {
    $owner = superAdmin();
    $editor = User::factory()->creativesEditor()->create();
    $other = User::factory()->creativesEditor()->create();
    $product = CreativeProduct::create(['name' => 'P', 'kind' => 'single', 'links' => ['https://x.ma/p'], 'status' => CreativeProductStatus::ACTIVE]);
    $request = ContentRequest::create([
        'creative_product_id' => $product->id, 'editor_id' => $editor->id, 'origin' => 'admin',
        'status' => ContentRequestStatus::VALIDATED, 'direction_points' => [], 'validated_at' => now(),
    ]);
    $a = CreativeCommission::create(['editor_id' => $editor->id, 'content_request_id' => $request->id, 'amount' => 120, 'description' => 'P · Videos ×1']);
    $b = CreativeCommission::create(['editor_id' => $editor->id, 'amount' => 40, 'description' => 'P · Statics ×2']);
    $c = CreativeCommission::create(['editor_id' => $other->id, 'amount' => 70, 'description' => 'Q · Videos ×1']);

    $this->actingAs($owner)->get(route('super-admin.creative-commissions.index'))->assertOk()
        ->assertInertia(fn ($page) => $page->component('super-admin/creative-commissions/index')
            ->where('isAdmin', true)
            ->has('entries.data', 3)
            ->where('entries.data.0.entry_type', 'creative')
            ->where('invoiceableCount', 3)
            ->where('invoiceableAgentCount', 2)
            ->has('agents', 2)
            ->where("totalsByAgent.{$editor->id}.earned", 160)
            ->where("totalsByAgent.{$editor->id}.pending", 160));

    // Ticked lines: one invoice per editor among them.
    $this->actingAs($owner)->post(route('super-admin.creative-commissions.invoices.store'), ['entry_ids' => [$a->id, $b->id, $c->id]])
        ->assertSessionHasNoErrors();

    $invoice = CreativeInvoice::where('user_id', $editor->id)->firstOrFail();
    expect(CreativeInvoice::count())->toBe(2)
        ->and($invoice->status)->toBe('issued')
        ->and((float) $invoice->total_amount)->toBe(160.0)
        ->and($a->fresh()->creative_invoice_id)->toBe($invoice->id)
        ->and($a->fresh()->paid_at)->toBeNull();

    // Invoiced lines are not invoiced twice.
    $this->actingAs($owner)->post(route('super-admin.creative-commissions.invoices.store'), ['entry_ids' => [$a->id]])
        ->assertSessionHasErrors('entry_ids.0');

    $this->actingAs($owner)->getJson(route('super-admin.creative-commissions.invoices.show', $invoice))->assertOk()
        ->assertJsonPath('invoice_number', $invoice->invoice_number)
        ->assertJsonPath('agent.name', $editor->name)
        ->assertJsonCount(2, 'entries');
    $this->actingAs($owner)->get(route('super-admin.creative-commissions.invoices.download', $invoice))->assertOk()
        ->assertHeader('content-type', 'application/pdf');

    $this->actingAs($owner)->patch(route('super-admin.creative-commissions.invoices.paid', $invoice))->assertRedirect();
    expect($invoice->fresh()->status)->toBe('paid')
        ->and($a->fresh()->paid_at)->not->toBeNull()
        ->and($c->fresh()->paid_at)->toBeNull();

    $this->actingAs($owner)->get(route('super-admin.creative-editors.index'))
        ->assertInertia(fn ($page) => $page->where('editors', fn ($rows) => collect($rows)->firstWhere('id', $editor->id)['paid'] == 160));

    // Nothing of it reaches a business's commissions.
    expect(CommissionLedgerEntry::withoutGlobalScopes()->count())->toBe(0);
});

test('an editor reads his own commissions and invoices, and nobody else\'s', function () {
    $editor = User::factory()->creativesEditor()->create();
    $other = User::factory()->creativesEditor()->create();
    CreativeCommission::create(['editor_id' => $editor->id, 'amount' => 50, 'description' => 'Mine']);
    $theirs = CreativeCommission::create(['editor_id' => $other->id, 'amount' => 90, 'description' => 'Theirs']);
    $theirInvoice = app(CreativePayService::class)->generateInvoices([$theirs->id])->first();

    $this->actingAs($editor)->get(route('creatives.commissions.index', ['agent_id' => $other->id]))->assertOk()
        ->assertInertia(fn ($page) => $page->component('creatives/commissions')
            ->where('isAdmin', false)
            ->has('entries.data', 1)
            ->where('entries.data.0.description', 'Mine')
            ->has('agents', 1)
            ->has('invoices.data', 0));

    $this->actingAs($editor)->getJson(route('creatives.commissions.invoices.show', $theirInvoice))->assertForbidden();
    $this->actingAs($other)->getJson(route('creatives.commissions.invoices.show', $theirInvoice))->assertOk();

    // The editor never invoices nor pays, and no business user gets in.
    $this->actingAs($editor)->get(route('super-admin.creative-commissions.index'))->assertForbidden();
    $this->actingAs($editor)->patch(route('super-admin.creative-commissions.invoices.paid', $theirInvoice))->assertForbidden();
    $this->actingAs(makeBusinessUser())->get(route('creatives.commissions.index'))->assertForbidden();
    $this->actingAs(makeBusinessUser())->get(route('super-admin.creative-commissions.index'))->assertForbidden();
});

test('the Team page no longer adds, edits or removes creatives editors', function () {
    $admin = makeBusinessUser();
    $editor = User::factory()->creativesEditor()->create();

    $this->actingAs($admin)->get(route('users.index'))
        ->assertInertia(fn ($page) => $page->where('users', fn ($users) => collect($users)->doesntContain('id', $editor->id)));
    $this->actingAs($admin)->get(route('users.create', ['role' => 'creatives_editor']))
        ->assertInertia(fn ($page) => $page->where('role', 'confirmation_agent'));

    $this->actingAs($admin)->post(route('users.store'), [
        'name' => 'Edit Or',
        'email' => 'editor2@example.com',
        'role' => 'creatives_editor',
        'status' => 'active',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
    ])->assertSessionHasErrors('role');

    $this->actingAs($admin)->get(route('users.edit', $editor))->assertNotFound();
    $this->actingAs($admin)->delete(route('users.destroy', $editor))->assertNotFound();
    expect($editor->fresh())->not->toBeNull();

    // Not even the super admin, inside a business.
    $owner = superAdminIn($admin->business_id);
    $this->actingAs($owner)->get(route('users.edit', $editor))->assertNotFound();
});

test('a creatives editor lands on Creatives and is kept out of every business', function () {
    $admin = makeBusinessUser();
    $editor = User::factory()->creativesEditor()->create();

    $this->post(route('login.store'), ['email' => $editor->email, 'password' => 'password'])
        ->assertRedirect(route('creatives.index'));

    $this->actingAs($editor)->get(route('dashboard'))->assertRedirect(route('creatives.index'));
    $this->actingAs($editor)->get(route('creatives.index'))->assertOk()
        ->assertInertia(fn ($page) => $page->component('creatives/editor'));

    $this->actingAs($editor)->get(route('orders.index'))->assertForbidden();
    $this->actingAs($editor)->get(route('products.index'))->assertForbidden();
    $this->actingAs($editor)->get(route('users.index'))->assertForbidden();
    $this->actingAs($editor)->get(route('commission-entries.index'))->assertForbidden();
    $this->actingAs($editor)->get(route('super-admin.creatives.index'))->assertForbidden();

    // The super admin runs the module from the platform; nobody of a
    // business opens it, nor the editor's screen.
    $this->actingAs(superAdmin())->get(route('super-admin.creatives.index'))->assertOk()
        ->assertInertia(fn ($page) => $page->component('super-admin/creatives/index'));
    $this->actingAs($admin)->get(route('creatives.index'))->assertForbidden();
    $this->actingAs($admin)->get(route('super-admin.creatives.index'))->assertForbidden();
    $confirmer = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT, 'business_id' => $admin->business_id]);
    $this->actingAs($confirmer)->get(route('creatives.index'))->assertForbidden();
});
