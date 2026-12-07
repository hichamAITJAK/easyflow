<?php

use App\Enums\ResearchTaskStatus;
use App\Enums\UserRole;
use App\Models\ResearchTask;
use App\Models\ResearchTaskFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake(ResearchTaskFile::DISK);
});

function researcher(): User
{
    return User::factory()->create(['business_id' => null, 'role' => UserRole::FULFILMENT_MANAGER]);
}

function researchPayload(User $assignee, array $overrides = []): array
{
    return [
        'title' => 'Neck massager',
        'kind' => 'sample',
        'assignee_id' => $assignee->id,
        'due_on' => now()->addDays(3)->toDateString(),
        'description' => 'With heat, grey or black.',
        'notes' => 'Ask for 100 pieces.',
        'links' => ['https://example.com/item/1', ''],
        'items' => [['body' => 'Ask the price'], ['body' => 'Check quality'], ['body' => '']],
        'images' => [UploadedFile::fake()->image('front.jpg'), UploadedFile::fake()->image('back.png')],
        ...$overrides,
    ];
}

test('the super admin gives a fulfilment manager a product to find', function () {
    $admin = superAdmin();
    $manager = researcher();

    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager))
        ->assertSessionHasNoErrors();

    $task = ResearchTask::firstOrFail();

    expect($task->assignee_id)->toBe($manager->id)
        ->and($task->status)->toBe(ResearchTaskStatus::TODO)
        ->and($task->links)->toBe(['https://example.com/item/1'])
        ->and($task->items()->pluck('body')->all())->toBe(['Ask the price', 'Check quality'])
        ->and($task->images()->count())->toBe(2);

    Storage::disk(ResearchTaskFile::DISK)->assertExists($task->images()->pluck('path')->all());

    // New for him: in his menu and on his board.
    $this->actingAs($manager)->get(route('fulfilment-manager.research.index'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/research/index')
            ->where('scope', 'fulfilment')
            ->where('researchWaiting', 1)
            ->has('tasks', 1)
            ->where('tasks.0.is_new', true)
            ->where('tasks.0.items_count', 2));

    // Opening the card clears it.
    $this->actingAs($manager)->get(route('fulfilment-manager.research.show', $task))
        ->assertOk()
        ->assertInertia(fn ($page) => $page->where('task.title', 'Neck massager')->has('task.images', 2));

    $this->actingAs($manager)->get(route('fulfilment-manager.research.index'))
        ->assertInertia(fn ($page) => $page->where('researchWaiting', 0)->where('tasks.0.is_new', false));
});

test('only a fulfilment manager can be given a card', function () {
    $agent = makeBusinessUser(['role' => UserRole::FULFILMENT_AGENT]);

    $this->actingAs(superAdmin())->post(route('super-admin.research.store'), researchPayload($agent))
        ->assertSessionHasErrors('assignee_id');

    expect(ResearchTask::count())->toBe(0);
});

test('he ticks the checklist, comments with a photo and closes the card', function () {
    $admin = superAdmin();
    $manager = researcher();
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();
    $item = $task->items()->first();

    $this->actingAs($manager)->put(route('research.items.toggle', [$task, $item]))->assertRedirect();

    expect($item->fresh()->done_at)->not->toBeNull()
        // Starting the list starts the card.
        ->and($task->fresh()->status)->toBe(ResearchTaskStatus::IN_PROGRESS);

    $this->actingAs($manager)->post(route('research.comments.store', $task), [
        'body' => '12 MAD a piece from 100.',
        'images' => [UploadedFile::fake()->image('sample.jpg')],
    ])->assertSessionHasNoErrors();

    $comment = $task->comments()->firstOrFail();
    expect($comment->files()->count())->toBe(1)
        // A comment's photo is not one of the card's images.
        ->and($task->images()->count())->toBe(2);

    // An empty comment is refused.
    $this->actingAs($manager)->post(route('research.comments.store', $task), ['body' => ''])
        ->assertSessionHasErrors('body');

    $this->actingAs($manager)->put(route('research.status', $task), ['status' => 'done'])->assertRedirect();
    expect($task->fresh()->status)->toBe(ResearchTaskStatus::DONE)
        ->and($task->fresh()->completed_at)->not->toBeNull();

    // The super admin sees it moved.
    $this->actingAs($admin)->get(route('super-admin.research.index'))
        ->assertInertia(fn ($page) => $page
            ->where('researchWaiting', 1)
            ->where('tasks.0.status', 'done')
            ->where('tasks.0.comments_count', 1));
});

test('a card is seen only by the super admin and the manager it is given to', function () {
    $manager = researcher();
    $other = researcher();
    $this->actingAs(superAdmin())->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();
    $file = $task->images()->firstOrFail();

    $this->actingAs($manager)->get(route('research.files.show', $file))->assertOk();
    $this->actingAs(superAdmin())->get(route('research.files.show', $file))->assertOk();

    $this->actingAs($other)->get(route('fulfilment-manager.research.show', $task))->assertNotFound();
    $this->actingAs($other)->get(route('research.files.show', $file))->assertNotFound();
    $this->actingAs($other)->post(route('research.comments.store', $task), ['body' => 'Hi'])->assertNotFound();
    $this->actingAs($other)->get(route('fulfilment-manager.research.index'))
        ->assertInertia(fn ($page) => $page->has('tasks', 0));

    // He works the card; he does not write it.
    $this->actingAs($manager)->post(route('super-admin.research.store'), researchPayload($manager))->assertForbidden();
    $this->actingAs($manager)->put(route('super-admin.research.update', $task), researchPayload($manager))->assertForbidden();
    $this->actingAs($manager)->delete(route('super-admin.research.destroy', $task))->assertForbidden();

    // Business people never see the module.
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $this->actingAs($admin)->get(route('research.files.show', $file))->assertForbidden();
    $this->actingAs($admin)->put(route('research.status', $task), ['status' => 'done'])->assertForbidden();
});

test('editing keeps ticked steps and removes the images taken out; deleting removes every file', function () {
    $admin = superAdmin();
    $manager = researcher();
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();
    [$first, $second] = $task->items()->get()->all();
    $this->actingAs($manager)->put(route('research.items.toggle', [$task, $first]));
    [$keep, $drop] = $task->images()->get()->all();

    $this->actingAs($admin)->put(route('super-admin.research.update', $task), researchPayload($manager, [
        'title' => 'Neck massager v2',
        'items' => [['id' => $first->id, 'body' => 'Ask the price (100 pcs)'], ['body' => 'Order one sample']],
        'images' => [UploadedFile::fake()->image('side.jpg')],
        'remove_image_ids' => [$drop->id],
    ]))->assertSessionHasNoErrors();

    $task->refresh();
    expect($task->title)->toBe('Neck massager v2')
        ->and($task->items()->pluck('body')->all())->toBe(['Ask the price (100 pcs)', 'Order one sample'])
        ->and($first->fresh()->done_at)->not->toBeNull()
        ->and($second->fresh())->toBeNull()
        ->and($task->images()->pluck('id')->contains($keep->id))->toBeTrue()
        ->and($task->images()->count())->toBe(2);
    Storage::disk(ResearchTaskFile::DISK)->assertMissing($drop->path);

    $this->actingAs($manager)->post(route('research.comments.store', $task), [
        'images' => [UploadedFile::fake()->image('sample.jpg')],
    ])->assertSessionHasNoErrors();
    $paths = $task->files()->pluck('path')->all();
    expect($paths)->toHaveCount(3);

    $this->actingAs($admin)->delete(route('super-admin.research.destroy', $task))
        ->assertRedirect(route('super-admin.research.index'));

    expect(ResearchTask::count())->toBe(0)
        ->and(ResearchTaskFile::count())->toBe(0);
    Storage::disk(ResearchTaskFile::DISK)->assertMissing($paths);
});

test('the photo picked as cover comes first, on create and on edit', function () {
    $admin = superAdmin();
    $manager = researcher();

    // Three new photos; the third is the cover.
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager, [
        'images' => [
            UploadedFile::fake()->image('a.jpg'),
            UploadedFile::fake()->image('b.jpg'),
            UploadedFile::fake()->image('c.jpg'),
        ],
        'image_order' => ['n:2', 'n:0', 'n:1'],
    ]))->assertSessionHasNoErrors();

    $task = ResearchTask::firstOrFail();
    expect($task->images()->pluck('original_name')->all())->toBe(['c.jpg', 'a.jpg', 'b.jpg']);

    // Edit: a new photo becomes the cover, the old ones follow.
    [$c, $a, $b] = $task->images()->get()->all();
    $this->actingAs($admin)->put(route('super-admin.research.update', $task), researchPayload($manager, [
        'images' => [UploadedFile::fake()->image('d.jpg')],
        'image_order' => ['n:0', "e:{$b->id}", "e:{$c->id}"],
        'remove_image_ids' => [$a->id],
    ]))->assertSessionHasNoErrors();

    expect($task->images()->pluck('original_name')->all())->toBe(['d.jpg', 'b.jpg', 'c.jpg']);

    $this->actingAs($admin)->get(route('super-admin.research.index'))
        ->assertInertia(fn ($page) => $page
            ->where('tasks.0.images_count', 3)
            ->where('tasks.0.links_count', 1)
            ->where('managers.0.businesses', 0));
});

test('found keeps what was found, can tick the steps left, and reopening forgets it', function () {
    $admin = superAdmin();
    $manager = researcher();
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();

    $this->actingAs($manager)->put(route('research.status', $task), [
        'status' => 'done',
        'price' => '105.5',
        'supplier' => ' Derb Omar ',
        'delivery_days' => 4,
        'note' => 'Linen is thin.',
        'tick_all' => true,
    ])->assertSessionHasNoErrors();

    $task->refresh();
    expect($task->status)->toBe(ResearchTaskStatus::DONE)
        ->and($task->result_price)->toBe('105.50')
        ->and($task->result_supplier)->toBe('Derb Omar')
        ->and($task->result_delivery_days)->toBe(4)
        ->and($task->items()->whereNull('done_at')->count())->toBe(0);

    // Both sides read it on the card, with the timeline.
    $this->actingAs($admin)->get(route('super-admin.research.show', $task))
        ->assertInertia(fn ($page) => $page
            ->where('task.result.price', 105.5)
            ->where('task.result.supplier', 'Derb Omar')
            ->where('task.events.0.type', 'created')
            ->where('task.events.1.type', 'found')
            ->where('task.events.1.data.delivery_days', 4)
            ->where('task.items.0.done_by', $manager->name)
            ->where('task.items.0.done_mine', false));

    $this->actingAs($manager)->put(route('research.status', $task), ['status' => 'in_progress'])
        ->assertSessionHasNoErrors();

    $task->refresh();
    expect($task->status)->toBe(ResearchTaskStatus::IN_PROGRESS)
        ->and($task->result_price)->toBeNull()
        ->and($task->result_supplier)->toBeNull()
        ->and($task->completed_at)->toBeNull()
        ->and($task->events()->pluck('type')->all())->toBe(['created', 'found', 'reopened']);
});

test('not found needs a reason', function () {
    $admin = superAdmin();
    $manager = researcher();
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();

    $this->actingAs($manager)->put(route('research.status', $task), ['status' => 'not_found'])
        ->assertSessionHasErrors('reason');
    expect($task->fresh()->status)->toBe(ResearchTaskStatus::TODO);

    $this->actingAs($manager)->put(route('research.status', $task), [
        'status' => 'not_found',
        'reason' => 'price_too_high',
        'details' => 'Best was 190 MAD.',
    ])->assertSessionHasNoErrors();

    $task->refresh();
    expect($task->status)->toBe(ResearchTaskStatus::NOT_FOUND)
        ->and($task->not_found_reason?->value)->toBe('price_too_high')
        ->and($task->not_found_details)->toBe('Best was 190 MAD.')
        ->and($task->events()->where('type', 'not_found')->first()->data)->toBe(['reason' => 'price_too_high', 'details' => 'Best was 190 MAD.']);
});

test('a comment is changed only by its author and removed by its author or the super admin', function () {
    $admin = superAdmin();
    $manager = researcher();
    $this->actingAs($admin)->post(route('super-admin.research.store'), researchPayload($manager));
    $task = ResearchTask::firstOrFail();

    $this->actingAs($manager)->post(route('research.comments.store', $task), [
        'body' => 'First price: 12 MAD.',
        'images' => [UploadedFile::fake()->image('sample.jpg')],
    ]);
    $comment = $task->comments()->firstOrFail();
    $path = $comment->files()->value('path');

    // Not his to change.
    $this->actingAs($admin)->put(route('research.comments.update', [$task, $comment]), ['body' => 'Changed'])
        ->assertForbidden();

    $this->actingAs($manager)->put(route('research.comments.update', [$task, $comment]), ['body' => 'First price: 11 MAD.'])
        ->assertSessionHasNoErrors();
    expect($comment->fresh()->body)->toBe('First price: 11 MAD.')
        ->and($comment->fresh()->edited_at)->not->toBeNull();

    // With a photo, the text may go.
    $this->actingAs($manager)->put(route('research.comments.update', [$task, $comment]), ['body' => ''])
        ->assertSessionHasNoErrors();
    expect($comment->fresh()->body)->toBeNull();

    // Another manager's card is not his.
    $stranger = researcher();
    $this->actingAs($stranger)->delete(route('research.comments.destroy', [$task, $comment]))->assertNotFound();

    // The super admin can remove it; its photo goes too.
    $this->actingAs($admin)->delete(route('research.comments.destroy', [$task, $comment]))->assertRedirect();
    expect($task->comments()->count())->toBe(0);
    Storage::disk(ResearchTaskFile::DISK)->assertMissing($path);

    // At most 4 photos in one comment.
    $this->actingAs($manager)->post(route('research.comments.store', $task), [
        'images' => array_map(fn ($i) => UploadedFile::fake()->image("p{$i}.jpg"), range(1, 5)),
    ])->assertSessionHasErrors('images');
});
