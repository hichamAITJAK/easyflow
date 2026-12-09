<?php

use App\Enums\UserRole;
use App\Models\AccountManagerProfile;
use App\Models\Business;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake(Message::DISK);
});

/** Someone of the given role in a business (a new one when none is given). */
function chatUser(UserRole $role, ?int $businessId = null, array $overrides = []): User
{
    return makeBusinessUser(array_filter([
        'role' => $role,
        'business_id' => $businessId,
        ...$overrides,
    ]));
}

/** An account manager looking after the business, with it open. */
function chatManager(int $businessId): User
{
    $manager = User::factory()->create(['business_id' => null, 'role' => UserRole::ACCOUNT_MANAGER]);

    AccountManagerProfile::create(['user_id' => $manager->id, 'payment_mode' => 'commission']);

    $service = app(AccountManagerService::class);
    $service->assign($manager, [$businessId => 5]);
    $service->open($manager->fresh(), Business::findOrFail($businessId));

    return $manager->fresh();
}

/** Send a message as JSON, the way the page does. */
function say(User $from, User $to, array $payload): TestResponse
{
    return test()->actingAs($from)->post(route('messages.send', $to), $payload, ['Accept' => 'application/json']);
}

// ------------------------------------------------------------ who talks

test('an admin writes to a confirmer: the conversation is created with the first message', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    say($admin, $agent, ['body' => '  How many callbacks today?  '])
        ->assertCreated()
        ->assertJsonPath('message.body', 'How many callbacks today?')
        ->assertJsonPath('conversation.other.id', $agent->id);

    expect(Conversation::withoutGlobalScopes()->count())->toBe(1);

    // The agent has one waiting; opening the conversation reads it.
    $this->actingAs($agent)->getJson(route('messages.unread'))->assertJsonPath('unread', 1);

    $this->actingAs($agent)->getJson(route('messages.thread', ['user' => $admin->id]))
        ->assertOk()
        ->assertJsonCount(1, 'messages')
        ->assertJsonPath('can_write', true)
        ->assertJsonPath('first_unread_id', Message::first()->id);

    $this->actingAs($agent)->getJson(route('messages.unread'))->assertJsonPath('unread', 0);

    // The same two people never get a second conversation.
    say($agent, $admin, ['body' => '14'])->assertCreated();
    expect(Conversation::withoutGlobalScopes()->count())->toBe(1);
});

test('team members write to each other', function () {
    $agent = chatUser(UserRole::CONFIRMATION_AGENT);
    $driver = chatUser(UserRole::DELIVERY_GUY, $agent->business_id);
    $packer = chatUser(UserRole::FULFILMENT_AGENT, $agent->business_id);

    say($agent, $driver, ['body' => 'Call her before you arrive.'])->assertCreated();
    say($driver, $packer, ['body' => 'Is the parcel ready?'])->assertCreated();
});

test('the account manager writes to everyone in his business; the team answers but does not write first', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $driver = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);
    $packer = chatUser(UserRole::FULFILMENT_AGENT, $admin->business_id);
    $editor = chatUser(UserRole::CREATIVES_EDITOR, $admin->business_id);
    $stranger = chatUser(UserRole::CONFIRMATION_AGENT);
    $manager = chatManager($admin->business_id);

    say($manager, $admin, ['body' => 'Your return rate went up.'])->assertCreated();
    say($admin, $manager, ['body' => 'I am looking at it.'])->assertCreated();

    // The team does not write first to him, and is not offered him.
    say($agent, $manager, ['body' => 'Hello'])->assertForbidden();
    $this->actingAs($agent)->getJson(route('messages.thread', ['user' => $manager->id]))->assertNotFound();
    $this->actingAs($agent)->get(route('messages.index'))
        ->assertInertia(fn ($page) => $page->where('contacts', fn ($contacts) => ! collect($contacts)->pluck('id')->contains($manager->id)));

    // He writes to each of them, and then they answer.
    foreach ([$agent, $driver, $packer] as $person) {
        say($manager, $person, ['body' => 'Hello'])->assertCreated();
        say($person, $manager, ['body' => 'Yes?'])->assertCreated();

        $this->actingAs($person)->getJson(route('messages.thread', ['user' => $manager->id]))
            ->assertOk()
            ->assertJsonCount(2, 'messages')
            ->assertJsonPath('can_write', true);
    }

    // Never a creatives editor, never another business's people.
    say($manager, $editor, ['body' => 'Hello'])->assertForbidden();
    say($manager, $stranger, ['body' => 'Hello'])->assertForbidden();

    // He is offered the whole team; the admin is offered him.
    $this->actingAs($manager)->get(route('messages.index'))
        ->assertInertia(fn ($page) => $page->where('contacts', fn ($contacts) => collect($contacts)->pluck('id')->sort()->values()->all()
            === collect([$admin->id, $agent->id, $driver->id, $packer->id])->sort()->values()->all()));

    $this->actingAs($admin)->get(route('messages.index'))
        ->assertInertia(fn ($page) => $page->where('contacts', fn ($contacts) => collect($contacts)->pluck('id')->contains($manager->id)));

    // From his own menu too, each named with the business.
    $this->actingAs($manager)->get(route('manager.messages'))
        ->assertInertia(fn ($page) => $page->where('contacts', fn ($contacts) => collect($contacts)->pluck('business', 'id')->sortKeys()->all()
            === collect([$admin->id => 'Acme', $agent->id => 'Acme', $driver->id => 'Acme', $packer->id => 'Acme'])->sortKeys()->all()));

    // His conversations with the team stay between the two: the admin
    // does not find them in the team's.
    $this->actingAs($admin)->getJson(route('messages.feed', ['scope' => 'team']))->assertJsonCount(0, 'conversations');

    // A business given to someone else: the agent can no longer answer.
    app(AccountManagerService::class)->assign($manager, []);
    say($agent, $manager->fresh(), ['body' => 'Still there?'])->assertForbidden();
});

test('nobody writes outside their business, and creatives editors are not part of messages', function () {
    $admin = chatUser(UserRole::ADMIN);
    $stranger = chatUser(UserRole::CONFIRMATION_AGENT);
    $editor = chatUser(UserRole::CREATIVES_EDITOR, $admin->business_id);

    say($admin, $stranger, ['body' => 'Hello'])->assertForbidden();
    say($admin, $editor, ['body' => 'Hello'])->assertForbidden();

    $this->actingAs($editor)->get(route('messages.index'))->assertForbidden();
    $this->actingAs($admin)->getJson(route('messages.thread', ['user' => $stranger->id]))->assertNotFound();
});

test('an empty message is refused', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    say($admin, $agent, ['body' => '   '])->assertStatus(422)->assertJsonValidationErrors('body');

    expect(Conversation::withoutGlobalScopes()->count())->toBe(0);
});

// ------------------------------------------------------------ who reads

test('the admin reads a conversation between two of his team, without taking part', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $driver = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);
    $other = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $outsider = chatUser(UserRole::ADMIN);

    $id = say($agent, $driver, ['body' => 'She paid 220 MAD in cash.'])->json('message.id');
    $conversation = Conversation::withoutGlobalScopes()->firstOrFail();

    $this->actingAs($admin)->getJson(route('messages.feed', ['scope' => 'team']))
        ->assertOk()
        ->assertJsonCount(1, 'conversations')
        ->assertJsonPath('conversations.0.mine', false)
        ->assertJsonCount(2, 'conversations.0.people');

    $this->actingAs($admin)->getJson(route('messages.thread', ['conversation' => $conversation->id]))
        ->assertOk()
        ->assertJsonPath('messages.0.body', 'She paid 220 MAD in cash.')
        ->assertJsonPath('can_write', false)
        ->assertJsonPath('messages.0.can_delete', false);

    // Reading is all: the admin cannot delete in it, and it stays unread
    // for the driver.
    $this->actingAs($admin)->postJson(route('messages.items.delete', $id))->assertForbidden();
    $this->actingAs($driver)->getJson(route('messages.unread'))->assertJsonPath('unread', 1);

    // A colleague, and another business's admin, cannot.
    $this->actingAs($other)->getJson(route('messages.thread', ['conversation' => $conversation->id]))->assertNotFound();
    $this->actingAs($other)->getJson(route('messages.feed', ['scope' => 'team']))->assertJsonCount(0, 'conversations');
    $this->actingAs($outsider)->getJson(route('messages.thread', ['conversation' => $conversation->id]))->assertNotFound();
});

test('the account manager reads the team conversations of the business he has open', function () {
    $admin = chatUser(UserRole::ADMIN);
    $secondAdmin = chatUser(UserRole::ADMIN, $admin->business_id);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $manager = chatManager($admin->business_id);

    say($admin, $agent, ['body' => 'Priority to orders over 300 MAD.'])->assertCreated();
    say($manager, $admin, ['body' => 'Between us.'])->assertCreated();

    $this->actingAs($manager)->getJson(route('messages.feed', ['scope' => 'team']))
        ->assertJsonCount(1, 'conversations')
        ->assertJsonPath('conversations.0.mine', false);

    // His own conversation with an admin is not a team conversation:
    // another admin does not read it.
    $this->actingAs($secondAdmin)->getJson(route('messages.feed', ['scope' => 'team']))
        ->assertJsonCount(1, 'conversations');

    $private = Conversation::withoutGlobalScopes()->where('user_high_id', $manager->id)->orWhere('user_low_id', $manager->id)->firstOrFail();
    $this->actingAs($secondAdmin)->getJson(route('messages.thread', ['conversation' => $private->id]))->assertNotFound();
});

// ------------------------------------------------------------ edit, delete

test('a message is edited for a few minutes only, and the first text is kept', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    $sent = say($admin, $agent, ['body' => 'Building 3'])->assertCreated();
    $id = $sent->json('message.id');

    expect($sent->json('message.edit_seconds'))->toBeGreaterThan(0);

    $this->actingAs($agent)->postJson(route('messages.items.edit', $id), ['body' => 'Hacked'])->assertForbidden();

    $this->actingAs($admin)->postJson(route('messages.items.edit', $id), ['body' => 'Building 4'])
        ->assertOk()
        ->assertJsonPath('message.body', 'Building 4')
        ->assertJsonPath('message.edited', true);

    $this->actingAs($admin)->postJson(route('messages.items.edit', $id), ['body' => 'Building 4, second floor'])
        ->assertOk()
        ->assertJsonPath('message.body', 'Building 4, second floor');

    $message = Message::findOrFail($id);
    expect($message->original_body)->toBe('Building 3')
        ->and($message->edited_at)->not->toBeNull();

    $this->travel(Message::EDIT_MINUTES + 1)->minutes();

    $this->actingAs($admin)->postJson(route('messages.items.edit', $id), ['body' => 'Building 5'])->assertStatus(422);
    expect($message->fresh()->body)->toBe('Building 4, second floor');
});

test('editing from the account manager inbox keeps an attached order from another managed business', function () {
    $first = chatUser(UserRole::ADMIN);
    $second = chatUser(UserRole::ADMIN);
    $manager = chatManager($second->business_id);
    $service = app(AccountManagerService::class);
    $service->assign($manager, [$first->business_id => 5, $second->business_id => 5]);

    $order = makeOrder($second->business_id);
    $id = say($manager->fresh(), $second, ['body' => 'Please check.', 'order_id' => $order->id])
        ->assertCreated()
        ->json('message.id');

    $service->open($manager->fresh(), Business::findOrFail($first->business_id));

    $this->actingAs($manager->fresh())
        ->postJson(route('messages.items.edit', ['message' => $id, 'wide' => 1]), ['body' => 'Please check today.'])
        ->assertOk()
        ->assertJsonPath('message.body', 'Please check today.')
        ->assertJsonPath('message.order.id', $order->id)
        ->assertJsonPath('message.order.can_open', false);
});

test('deleting a message leaves a line in its place and removes its photo', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    $id = say($agent, $admin, ['body' => 'Wrong photo', 'image' => UploadedFile::fake()->image('door.jpg', 800, 600)])->json('message.id');
    $path = Message::findOrFail($id)->image_path;
    Storage::disk(Message::DISK)->assertExists($path);

    $this->actingAs($agent)->postJson(route('messages.items.delete', $id))
        ->assertOk()
        ->assertJsonPath('message.deleted', true)
        ->assertJsonPath('message.body', null)
        ->assertJsonPath('message.image', null);

    Storage::disk(Message::DISK)->assertMissing($path);
    $this->actingAs($admin)->get(route('messages.items.image', $id))->assertNotFound();

    // In his own conversations the admin may delete what others wrote;
    // a team member may not.
    $fromAdmin = say($admin, $agent, ['body' => 'Mine'])->json('message.id');
    $this->actingAs($agent)->postJson(route('messages.items.delete', $fromAdmin))->assertForbidden();

    $fromAgent = say($agent, $admin, ['body' => 'Not for here'])->json('message.id');
    $this->actingAs($admin)->postJson(route('messages.items.delete', $fromAgent))->assertOk();
});

// ------------------------------------------------------------ photos

test('a photo is kept off the public disk and served only to those who read the conversation', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $colleague = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);
    $outsider = chatUser(UserRole::ADMIN);

    $response = say($agent, $admin, ['image' => UploadedFile::fake()->image('0612345678.jpg', 640, 480)])->assertCreated();
    $message = Message::findOrFail($response->json('message.id'));

    expect($message->body)->toBeNull()
        ->and($message->image_path)->toStartWith("messages/{$admin->business_id}/")
        ->and($message->image_path)->not->toContain('0612345678');

    Storage::disk('public')->assertMissing($message->image_path);

    $this->actingAs($admin)->get(route('messages.items.image', $message))->assertOk();
    $this->actingAs($colleague)->get(route('messages.items.image', $message))->assertNotFound();
    $this->actingAs($outsider)->get(route('messages.items.image', $message))->assertNotFound();
});

test('a large photo is shrunk, and a file that is not a photo or too heavy is refused', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    $id = say($admin, $agent, ['image' => UploadedFile::fake()->image('big.jpg', 3200, 2400)])->assertCreated()->json('message.id');
    $message = Message::findOrFail($id);

    expect($message->image_width)->toBe(1600)
        ->and($message->image_height)->toBe(1200);

    say($admin, $agent, ['image' => UploadedFile::fake()->create('notes.pdf', 100, 'application/pdf')])
        ->assertStatus(422)->assertJsonValidationErrors('image');

    say($admin, $agent, ['image' => UploadedFile::fake()->image('heavy.jpg')->size(6000)])
        ->assertStatus(422)->assertJsonValidationErrors('image');
});

// ------------------------------------------------------------ orders

test('an order travels only between the account manager, admins and confirmers', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $driver = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);

    $own = makeOrder($admin->business_id, ['reference' => 'ORD-OWN111', 'assigned_agent_id' => $agent->id, 'customer_city' => 'Temara']);
    $notHis = makeOrder($admin->business_id, ['reference' => 'ORD-NOT222']);

    say($agent, $admin, ['body' => 'She wants an invoice.', 'order_id' => $own->id])
        ->assertCreated()
        ->assertJsonPath('message.order.reference', 'ORD-OWN111')
        ->assertJsonPath('message.order.can_open', true)
        ->assertJsonPath('message.order.customer', 'Jane Doe');

    // Not an order of his, and never to delivery.
    say($agent, $admin, ['order_id' => $notHis->id])->assertStatus(422)->assertJsonValidationErrors('order_id');
    say($admin, $driver, ['order_id' => $own->id])->assertStatus(422)->assertJsonValidationErrors('order_id');

    // The admin sends any order; the agent sees the card, without the
    // customer's name when the order is not his.
    say($admin, $agent, ['order_id' => $notHis->id])->assertCreated();

    $this->actingAs($agent)->getJson(route('messages.thread', ['user' => $admin->id]))
        ->assertJsonPath('messages.1.order.reference', 'ORD-NOT222')
        ->assertJsonPath('messages.1.order.can_open', false)
        ->assertJsonPath('messages.1.order.customer', null);

    // The picker offers a confirmer his own orders only.
    $this->actingAs($agent)->getJson(route('messages.orders', ['search' => 'ORD-']))
        ->assertOk()
        ->assertJsonCount(1, 'orders')
        ->assertJsonPath('orders.0.reference', 'ORD-OWN111');

    $this->actingAs($driver)->getJson(route('messages.orders'))->assertForbidden();
});

// ------------------------------------------------------------ news

test('the feed brings what is new and what was changed since the last look', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);

    $first = say($admin, $agent, ['body' => 'One'])->json('message.id');

    $look = $this->actingAs($agent)->getJson(route('messages.feed', ['user' => $admin->id, 'after' => 0]))
        ->assertOk()
        ->assertJsonCount(1, 'thread.messages')
        ->assertJsonPath('unread', 1)
        ->assertJsonPath('conversations.0.unread', 1)
        ->assertJsonPath('conversations.0.preview.body', 'One');

    $this->travel(10)->seconds();

    $second = say($admin, $agent, ['body' => 'Two'])->json('message.id');
    $this->actingAs($admin)->postJson(route('messages.items.edit', $first), ['body' => 'One, corrected'])->assertOk();

    // Looking at it: the new message and the edit arrive, and are read.
    $this->actingAs($agent)->getJson(route('messages.feed', ['user' => $admin->id, 'after' => $first, 'since' => $look->json('now'), 'seen' => 1]))
        ->assertOk()
        ->assertJsonCount(2, 'thread.messages')
        ->assertJsonPath('thread.messages.0.body', 'One, corrected')
        ->assertJsonPath('thread.messages.1.id', $second)
        ->assertJsonPath('unread', 0);
});

test('searching finds a conversation by a name or by words in a message', function () {
    $admin = chatUser(UserRole::ADMIN);
    $salma = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id, ['name' => 'Salma Bennani']);
    $hamza = chatUser(UserRole::DELIVERY_GUY, $admin->business_id, ['name' => 'Hamza Idrissi']);

    say($admin, $salma, ['body' => 'Priority to FAIZAT orders'])->assertCreated();
    say($admin, $hamza, ['body' => 'Building 4, second floor'])->assertCreated();

    $this->actingAs($admin)->getJson(route('messages.feed', ['search' => 'salma']))
        ->assertJsonCount(1, 'conversations')
        ->assertJsonPath('conversations.0.other.id', $salma->id);

    $this->actingAs($admin)->getJson(route('messages.feed', ['search' => 'second floor']))
        ->assertJsonCount(1, 'conversations')
        ->assertJsonPath('conversations.0.other.id', $hamza->id);
});

// ------------------------------------------------------------ clean-up

test('messages older than the keeping period are removed with their photos', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $driver = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);

    $old = say($admin, $agent, ['body' => 'Old', 'image' => UploadedFile::fake()->image('old.jpg')])->json('message.id');
    say($admin, $driver, ['body' => 'Old too'])->assertCreated();
    $oldPath = Message::findOrFail($old)->image_path;

    $this->travel(Message::KEEP_DAYS + 1)->days();

    $recent = say($agent, $admin, ['body' => 'Recent'])->json('message.id');

    $this->artisan('messages:prune')->assertSuccessful();

    expect(Message::pluck('id')->all())->toBe([$recent]);
    Storage::disk(Message::DISK)->assertMissing($oldPath);

    // The conversation left empty goes too; the other one stays.
    expect(Conversation::withoutGlobalScopes()->count())->toBe(1);
});

test('deleting a user removes all of their conversations and photos', function () {
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $driver = chatUser(UserRole::DELIVERY_GUY, $admin->business_id);

    $id = say($agent, $driver, ['image' => UploadedFile::fake()->image('door.jpg')])->json('message.id');
    say($admin, $agent, ['body' => 'Hello'])->assertCreated();
    say($admin, $driver, ['body' => 'Stays'])->assertCreated();
    $path = Message::findOrFail($id)->image_path;

    $this->actingAs($admin)->delete(route('users.destroy', $agent))->assertRedirect();

    expect(Conversation::withoutGlobalScopes()->count())->toBe(1)
        ->and(Message::pluck('body')->all())->toBe(['Stays']);
    Storage::disk(Message::DISK)->assertMissing($path);
});

// ------------------------------------------------------------ platform staff

test('the super admin talks to admins and account managers, never to the teams', function () {
    $owner = superAdmin();
    $admin = chatUser(UserRole::ADMIN);
    $agent = chatUser(UserRole::CONFIRMATION_AGENT, $admin->business_id);
    $manager = chatManager($admin->business_id);

    // With an admin the conversation is his business's; with an account
    // manager it is no business's.
    say($owner, $admin, ['body' => 'Your store is live.'])->assertCreated()->assertJsonPath('conversation.other.business', 'Acme');
    say($owner, $manager, ['body' => 'Two new businesses for you.'])->assertCreated()->assertJsonPath('conversation.other.business', null);

    expect(Conversation::withoutGlobalScopes()->orderBy('id')->pluck('business_id')->all())->toBe([$admin->business_id, null]);

    say($owner, $agent, ['body' => 'Hello'])->assertForbidden();
    say($agent, $owner, ['body' => 'Hello'])->assertForbidden();

    // The admin answers from his own Messages page, where the super admin
    // is offered to him.
    say($admin, $owner, ['body' => 'Thank you.'])->assertCreated();

    $this->actingAs($admin)->get(route('messages.index'))->assertInertia(fn ($page) => $page
        ->where('contacts', fn ($contacts) => collect($contacts)->pluck('id')->contains($owner->id))
        ->where('conversations.0.other.id', $owner->id));

    $this->actingAs($agent)->get(route('messages.index'))
        ->assertInertia(fn ($page) => $page->where('contacts', fn ($contacts) => ! collect($contacts)->pluck('id')->contains($owner->id)));

    // His own page: everyone he can reach, admins named with their business.
    $this->actingAs($owner)->get(route('super-admin.messages'))->assertInertia(fn ($page) => $page
        ->component('super-admin/messages')
        ->where('wide', true)
        ->where('canOversee', false)
        ->has('conversations', 2)
        ->where('contacts', fn ($contacts) => collect($contacts)->pluck('business', 'id')->sortKeys()->all()
            === collect([$admin->id => 'Acme', $manager->id => null])->sortKeys()->all()));

    $this->actingAs($owner)->getJson(route('messages.unread'))->assertJsonPath('unread', 1);
    $this->actingAs($owner)->getJson(route('messages.thread', ['user' => $admin->id]))
        ->assertOk()
        ->assertJsonCount(2, 'messages')
        ->assertJsonPath('can_write', true)
        ->assertJsonPath('can_link_orders', false);
    $this->actingAs($owner)->getJson(route('messages.unread'))->assertJsonPath('unread', 0);

    $this->actingAs($agent)->get(route('super-admin.messages'))->assertForbidden();
});

test('a conversation with the super admin is read by its two people alone', function () {
    $owner = superAdmin();
    $admin = chatUser(UserRole::ADMIN);
    $partner = chatUser(UserRole::ADMIN, $admin->business_id);
    $manager = chatManager($admin->business_id);

    $id = say($owner, $admin, ['body' => 'About your invoice.'])->json('message.id');
    $conversation = Conversation::withoutGlobalScopes()->firstOrFail();

    foreach ([$partner, $manager] as $reader) {
        $this->actingAs($reader)->getJson(route('messages.feed', ['scope' => 'team']))->assertOk()->assertJsonCount(0, 'conversations');
        $this->actingAs($reader)->getJson(route('messages.thread', ['conversation' => $conversation->id]))->assertNotFound();
    }

    // The admin cannot delete what the super admin wrote; the super admin
    // deletes in his own conversations.
    $this->actingAs($admin)->postJson(route('messages.items.delete', $id))->assertForbidden();
    $this->actingAs($admin)->getJson(route('messages.thread', ['user' => $owner->id]))->assertJsonPath('messages.0.can_delete', false);

    $reply = say($admin, $owner, ['body' => 'Wrong amount'])->json('message.id');
    $this->actingAs($owner)->postJson(route('messages.items.delete', $reply))->assertOk()->assertJsonPath('message.deleted', true);
});

test('the account manager reads every business he looks after from his own menu', function () {
    $owner = superAdmin();
    $first = chatUser(UserRole::ADMIN);
    $second = chatUser(UserRole::ADMIN);
    $stranger = chatUser(UserRole::ADMIN);

    Business::whereKey($second->business_id)->update(['name' => 'Atlas']);

    $manager = chatManager($first->business_id);
    app(AccountManagerService::class)->assign($manager, [$first->business_id => 5, $second->business_id => 5]);
    $manager = $manager->fresh();

    // He has the first business open: from inside it he reaches its admin only.
    say($manager, $second, ['body' => 'Hello'])->assertForbidden();
    $this->actingAs($manager)->post(route('messages.send', ['recipient' => $second, 'wide' => 1]), ['body' => 'Your stock is low.'], ['Accept' => 'application/json'])
        ->assertCreated()
        ->assertJsonPath('conversation.other.business', 'Atlas');
    $this->actingAs($manager)->post(route('messages.send', ['recipient' => $stranger, 'wide' => 1]), ['body' => 'Hello'], ['Accept' => 'application/json'])
        ->assertForbidden();

    say($first, $manager, ['body' => 'Can you check order 12?'])->assertCreated();
    say($owner, $manager, ['body' => 'Payout sent.'])->assertCreated();
    say($owner, $manager, ['body' => 'Check your bank.'])->assertCreated();

    // One conversation with the super admin, however many messages.
    expect(Conversation::withoutGlobalScopes()->whereNull('business_id')->count())->toBe(1);

    // Inside the business: that business only.
    $this->actingAs($manager)->get(route('messages.index'))->assertInertia(fn ($page) => $page
        ->where('wide', false)
        ->has('conversations', 1)
        ->where('conversations.0.other.id', $first->id));
    $this->actingAs($manager)->getJson(route('messages.unread'))->assertJsonPath('unread', 1);

    // His own menu: the three of them, and everything waiting.
    $this->actingAs($manager)->get(route('manager.messages'))->assertInertia(fn ($page) => $page
        ->component('manager/messages')
        ->where('wide', true)
        ->has('conversations', 3)
        ->where('conversations', fn ($list) => collect($list)->pluck('other.business', 'other.id')->sortKeys()->all()
            === collect([$owner->id => null, $first->id => 'Acme', $second->id => 'Atlas'])->sortKeys()->all())
        ->where('contacts', fn ($contacts) => collect($contacts)->pluck('id')->sort()->values()->all()
            === collect([$owner->id, $first->id, $second->id])->sort()->values()->all())
        ->where('messagesUnreadAll', 3));

    $this->actingAs($manager)->getJson(route('messages.unread', ['wide' => 1]))->assertJsonPath('unread', 3);
    $this->actingAs($manager)->getJson(route('messages.feed', ['wide' => 1, 'user' => $owner->id, 'after' => 0, 'seen' => 1]))
        ->assertOk()
        ->assertJsonCount(3, 'conversations')
        ->assertJsonCount(2, 'thread.messages')
        ->assertJsonPath('unread', 1);

    // The super admin's conversation is not part of any business's page.
    $this->actingAs($manager)->getJson(route('messages.thread', ['user' => $owner->id]))->assertNotFound();
    $this->actingAs($manager)->getJson(route('messages.thread', ['user' => $owner->id, 'wide' => 1]))->assertOk()->assertJsonPath('can_write', true);

    // A business given to someone else takes its conversation with it.
    app(AccountManagerService::class)->assign($manager, [$first->business_id => 5]);

    $this->actingAs($manager->fresh())->getJson(route('messages.feed', ['wide' => 1]))->assertJsonCount(2, 'conversations');
    $this->actingAs($manager->fresh())->getJson(route('messages.thread', ['user' => $second->id, 'wide' => 1]))->assertNotFound();

    // Nobody else has the wide view.
    $this->actingAs($first)->get(route('manager.messages'))->assertForbidden();
    $this->actingAs($first)->getJson(route('messages.feed', ['wide' => 1]))->assertJsonCount(1, 'conversations');
});
