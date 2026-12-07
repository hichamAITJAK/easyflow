<?php

use App\Enums\UserRole;
use App\Models\AccountManagerProfile;
use App\Models\Business;
use App\Models\BusinessAccess;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake(Message::DISK);
});

/** An account manager looking after the business. */
function managerOf(int $businessId): User
{
    $manager = User::factory()->create(['business_id' => null, 'role' => UserRole::ACCOUNT_MANAGER]);
    AccountManagerProfile::create(['user_id' => $manager->id, 'payment_mode' => 'commission']);
    app(AccountManagerService::class)->assign($manager, [$businessId => 5]);

    return $manager->fresh();
}

// ------------------------------------------------------------ open a business

test('the super admin opens a business and works in it as its admin', function () {
    $admin = makeBusinessUser();
    $owner = superAdmin();

    // With no business open the tenant app is closed to him.
    $this->actingAs($owner)->get(route('orders.index'))->assertForbidden();
    $this->actingAs($owner)->get(route('dashboard'))->assertRedirect(route('super-admin.home'));

    $this->actingAs($owner)->post(route('super-admin.businesses.open', $admin->business_id))
        ->assertRedirect(route('dashboard'));

    $owner->refresh();
    expect($owner->business_id)->toBe($admin->business_id)
        // He stays platform staff: on no business's own list.
        ->and((int) $owner->getRawOriginal('business_id'))->toBe(0)
        ->and(User::where('business_id', $admin->business_id)->pluck('id')->all())->toBe([$admin->id]);

    $this->actingAs($owner)->get(route('dashboard'))->assertOk();
    $this->actingAs($owner)->get(route('orders.index'))->assertOk();
    $this->actingAs($owner)->get(route('commission-entries.index'))->assertOk();
    $this->actingAs($owner)->get(route('finance.cash.index'))->assertOk();
    $this->actingAs($owner)->get(route('settlements.index'))->assertOk();
    $this->actingAs($owner)->get(route('reviews.index'))->assertOk();
    // The business's own products (stores and manual): he browses and
    // edits them like its admin. Not the Creatives products.
    $this->actingAs($owner)->get(route('products.index'))->assertOk();
    $this->actingAs($owner)->get(route('products.create'))->assertOk();

    // The switcher lists every business, the open one marked.
    $other = Business::create(['name' => 'Zeta', 'slug' => 'zeta']);
    $this->actingAs($owner)->get(route('dashboard'))->assertInertia(fn ($page) => $page
        ->where('auth.managedBusinesses', fn ($list) => collect($list)->pluck('id')->sort()->values()->all() === collect([$admin->business_id, $other->id])->sort()->values()->all())
        ->where('auth.managedBusinesses', fn ($list) => collect($list)->firstWhere('open', true)['id'] === $admin->business_id)
        ->where('auth.can.manageReviews', true));
});

test('a platform page closes the business he had open', function () {
    $admin = makeBusinessUser();
    $owner = superAdminIn($admin->business_id);

    $this->actingAs($owner)->get(route('super-admin.businesses.index'))->assertOk();

    expect($owner->fresh()->active_business_id)->toBeNull();
    $this->actingAs($owner->fresh())->get(route('orders.index'))->assertForbidden();
});

test('the business admin cannot touch the super admin who has his business open', function () {
    $admin = makeBusinessUser();
    $owner = superAdminIn($admin->business_id);

    $this->actingAs($admin)->get(route('users.edit', $owner))->assertNotFound();
    $this->actingAs($admin)->delete(route('users.destroy', $owner))->assertNotFound();
    $this->actingAs($admin)->get(route('users.index'))
        ->assertInertia(fn ($page) => $page->where('users', fn ($users) => collect($users)->doesntContain('id', $owner->id)));
});

test('reviews and creatives are gone from the business admin', function () {
    $admin = makeBusinessUser();

    $this->actingAs($admin)->get(route('reviews.index'))->assertForbidden();
    $this->actingAs($admin)->get(route('creatives.index'))->assertForbidden();
    $this->actingAs($admin)->get(route('dashboard'))->assertInertia(fn ($page) => $page
        ->where('auth.can.manageReviews', false));

    // The account manager keeps reviews inside his business, not creatives.
    $manager = managerOf($admin->business_id);
    app(AccountManagerService::class)->open($manager, Business::findOrFail($admin->business_id));

    $this->actingAs($manager->fresh())->get(route('reviews.index'))->assertOk();
    $this->actingAs($manager->fresh())->get(route('creatives.index'))->assertForbidden();
});

// ------------------------------------------------------------ messages

test('the super admin reads every conversation of the business he has open, without taking part', function () {
    $admin = makeBusinessUser();
    $agent = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT, 'business_id' => $admin->business_id]);
    $colleague = makeBusinessUser(['role' => UserRole::FULFILMENT_AGENT, 'business_id' => $admin->business_id]);
    $manager = managerOf($admin->business_id);
    app(AccountManagerService::class)->open($manager, Business::findOrFail($admin->business_id));

    $this->actingAs($colleague)->postJson(route('messages.send', $agent), ['body' => 'Call the Rabat orders first.'])->assertCreated();
    $this->actingAs($manager->fresh())->postJson(route('messages.send', $agent), ['body' => 'Good job today.'])->assertCreated();

    $elsewhere = makeBusinessUser(['role' => UserRole::FULFILMENT_AGENT]);
    $elsewhereAgent = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT, 'business_id' => $elsewhere->business_id]);
    $this->actingAs($elsewhere)->postJson(route('messages.send', $elsewhereAgent), ['body' => 'Not yours.'])->assertCreated();

    $owner = superAdminIn($admin->business_id);

    $this->actingAs($owner)->get(route('messages.index'))->assertInertia(fn ($page) => $page
        ->where('wide', false)
        ->where('canOversee', true));

    // Both conversations of the business, the account manager's included;
    // none of the other business.
    $this->actingAs($owner)->getJson(route('messages.feed', ['scope' => 'team']))
        ->assertOk()
        ->assertJsonCount(2, 'conversations')
        ->assertJsonPath('conversations.0.mine', false);

    $managers = Conversation::withoutGlobalScopes()
        ->where(fn ($query) => $query->where('user_low_id', $manager->id)->orWhere('user_high_id', $manager->id))
        ->firstOrFail();

    $this->actingAs($owner)->getJson(route('messages.thread', ['conversation' => $managers->id]))
        ->assertOk()
        ->assertJsonPath('can_write', false);

    $foreign = Conversation::withoutGlobalScopes()->where('business_id', $elsewhere->business_id)->firstOrFail();
    $this->actingAs($owner)->getJson(route('messages.thread', ['conversation' => $foreign->id]))->assertNotFound();

    // Reading is not deleting.
    $message = Message::where('conversation_id', $managers->id)->firstOrFail();
    $this->actingAs($owner)->postJson(route('messages.items.delete', $message->id))->assertForbidden();
});

// ------------------------------------------------------------ accesses

test('the super admin keeps the logins of a business, encrypted', function () {
    $admin = makeBusinessUser();
    $owner = superAdmin();

    $this->actingAs($owner)->post(route('super-admin.businesses.accesses.store', $admin->business_id), [
        'kind' => 'courier',
        'label' => 'Sendit',
        'url' => 'app.sendit.ma',
        'login' => 'ops@acme.ma',
        'secret' => 'S3cret!',
        'notes' => 'PIN 1234',
    ])->assertSessionHasNoErrors()->assertRedirect();

    $access = BusinessAccess::firstOrFail();
    expect($access->secret)->toBe('S3cret!')
        ->and($access->created_by)->toBe($owner->id);

    // Never stored in the clear.
    $raw = DB::table('business_accesses')->first();
    expect($raw->secret)->not->toContain('S3cret')
        ->and($raw->login)->not->toContain('ops@acme')
        ->and($raw->notes)->not->toContain('1234');

    $this->actingAs($owner)->get(route('super-admin.businesses.accesses.index', $admin->business_id))
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/businesses/accesses')
            ->where('scope', 'platform')
            ->where('accesses.0.secret', 'S3cret!'));

    $this->actingAs($owner)->patch(route('super-admin.businesses.accesses.update', [$admin->business_id, $access->id]), [
        // The page sends every field; an emptied one is cleared.
        'kind' => 'bank',
        'label' => 'CIH Bank',
        'url' => '',
        'login' => '',
        'secret' => 'N3w',
        'notes' => '',
    ])->assertSessionHasNoErrors();

    expect($access->fresh()->kind->value)->toBe('bank')
        ->and($access->fresh()->secret)->toBe('N3w')
        ->and($access->fresh()->login)->toBeNull();

    // An access of one business is never reached through another.
    $other = makeBusinessUser();
    $this->actingAs($owner)->delete(route('super-admin.businesses.accesses.destroy', [$other->business_id, $access->id]))->assertNotFound();

    $this->actingAs($owner)->delete(route('super-admin.businesses.accesses.destroy', [$admin->business_id, $access->id]))->assertRedirect();
    expect(BusinessAccess::count())->toBe(0);
});

test('the account manager reads the logins of his businesses only; the business never sees them', function () {
    $admin = makeBusinessUser();
    $access = BusinessAccess::create([
        'business_id' => $admin->business_id,
        'kind' => 'store',
        'label' => 'Shopify',
        'secret' => 'shpat_x',
    ]);

    $manager = managerOf($admin->business_id);

    $this->actingAs($manager)->get(route('manager.businesses.accesses', $admin->business_id))
        ->assertInertia(fn ($page) => $page
            ->where('scope', 'manager')
            ->where('accesses.0.secret', 'shpat_x'));

    // Read only: the write routes are the super admin's.
    $this->actingAs($manager)->post(route('super-admin.businesses.accesses.store', $admin->business_id), [
        'kind' => 'other', 'label' => 'x',
    ])->assertForbidden();

    // Not a business of his.
    $other = makeBusinessUser();
    $this->actingAs($manager)->get(route('manager.businesses.accesses', $other->business_id))->assertNotFound();

    // The business's own people never reach them.
    $this->actingAs($admin)->get(route('super-admin.businesses.accesses.index', $admin->business_id))->assertForbidden();
    $this->actingAs($admin)->get(route('manager.businesses.accesses', $admin->business_id))->assertForbidden();

    expect($access->fresh())->not->toBeNull();
});
