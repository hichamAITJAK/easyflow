<?php

use App\Enums\UserRole;
use App\Models\AgentScope;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Review;
use App\Models\ReviewFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake(ReviewFile::DISK);
});

function reviewProduct(int $businessId, string $name = 'Hoodie Abaya'): Product
{
    return Product::create([
        'business_id' => $businessId,
        'name' => $name,
        'price' => 220,
        'is_active' => true,
    ]);
}

function confirmer(?int $businessId = null): User
{
    return makeBusinessUser(array_filter([
        'role' => UserRole::CONFIRMATION_AGENT,
        'business_id' => $businessId,
    ]));
}

test('a confirmer saves a screenshot review with several files, kept off the public disk', function () {
    $agent = confirmer();
    $product = reviewProduct($agent->business_id);
    $order = makeOrder($agent->business_id);

    $response = $this->actingAs($agent)->post(route('reviews.store'), [
        'product_id' => $product->id,
        'order_id' => $order->id,
        'kind' => 'screenshot',
        'files' => [
            UploadedFile::fake()->image('0612345678-chat.jpg'),
            UploadedFile::fake()->image('second.png'),
        ],
        'customer_name' => ' Salma ',
        'customer_city' => 'Temara',
        'note' => 'Great for a carousel',
        'consent' => '1',
    ], ['Accept' => 'application/json']);

    $response->assertCreated()
        ->assertJsonPath('review.kind', 'screenshot')
        ->assertJsonPath('review.customer_name', 'Salma')
        ->assertJsonPath('review.consent', true)
        ->assertJsonCount(2, 'review.files');

    $review = Review::withoutGlobalScopes()->firstOrFail();
    $files = ReviewFile::orderBy('position')->get();

    expect($review->created_by)->toBe($agent->id)
        ->and($review->order_id)->toBe($order->id)
        ->and($files)->toHaveCount(2)
        // A random name: the customer's own file name can carry their number.
        ->and($files[0]->path)->not->toContain('0612345678')
        ->and($files[0]->path)->toStartWith("reviews/{$agent->business_id}/");

    Storage::disk(ReviewFile::DISK)->assertExists($files[0]->path);
    Storage::disk('public')->assertMissing($files[0]->path);
});

test('a text review is the customer\'s words and takes no file', function () {
    $agent = confirmer();
    $product = reviewProduct($agent->business_id);

    $this->actingAs($agent)->postJson(route('reviews.store'), ['product_id' => $product->id, 'kind' => 'text'])
        ->assertJsonValidationErrors('text');

    $this->actingAs($agent)->post(route('reviews.store'), [
        'product_id' => $product->id,
        'kind' => 'text',
        'text' => 'السيروم ممتاز',
        'files' => [UploadedFile::fake()->image('a.jpg')],
    ], ['Accept' => 'application/json'])->assertJsonValidationErrors('files');

    $this->actingAs($agent)->postJson(route('reviews.store'), [
        'product_id' => $product->id,
        'kind' => 'text',
        'text' => 'السيروم ممتاز',
    ])->assertCreated()->assertJsonPath('review.text', 'السيروم ممتاز');
});

test('files of the wrong kind, too large or too long are refused', function () {
    $agent = confirmer();
    $product = reviewProduct($agent->business_id);
    $post = fn (array $data) => $this->actingAs($agent)->post(route('reviews.store'), ['product_id' => $product->id, ...$data], ['Accept' => 'application/json']);

    // A PDF is not a screenshot.
    $post(['kind' => 'screenshot', 'files' => [UploadedFile::fake()->create('chat.pdf', 100, 'application/pdf')]])
        ->assertJsonValidationErrors('files.0');

    // 5 MB is the limit for an image.
    $post(['kind' => 'screenshot', 'files' => [UploadedFile::fake()->image('big.jpg')->size(6 * 1024)]])
        ->assertJsonValidationErrors('files.0');

    // 10 MB for a voice message.
    $post(['kind' => 'voice', 'files' => [UploadedFile::fake()->create('voice.mp3', 11 * 1024, 'audio/mpeg')]])
        ->assertJsonValidationErrors('files.0');

    // Ten seconds for a video.
    $post(['kind' => 'video', 'duration' => 14, 'files' => [UploadedFile::fake()->create('clip.mp4', 2000, 'video/mp4')]])
        ->assertJsonValidationErrors('duration');

    // One file only for a voice message.
    $post(['kind' => 'voice', 'files' => [
        UploadedFile::fake()->create('a.mp3', 100, 'audio/mpeg'),
        UploadedFile::fake()->create('b.mp3', 100, 'audio/mpeg'),
    ]])->assertJsonValidationErrors('files');

    expect(Review::withoutGlobalScopes()->count())->toBe(0);

    // The accepted ones go through.
    $post(['kind' => 'voice', 'duration' => 12, 'files' => [UploadedFile::fake()->create('voice.mp3', 500, 'audio/mpeg')]])->assertCreated();
    $post(['kind' => 'video', 'duration' => 8, 'files' => [UploadedFile::fake()->create('clip.mp4', 2000, 'video/mp4')]])
        ->assertCreated()
        ->assertJsonPath('review.files.0.duration', 8);
});

test('reviews and their files belong to one business', function () {
    $agent = confirmer();
    $stranger = confirmer();
    $product = reviewProduct($agent->business_id);

    // A product of another business cannot be reviewed from here.
    $this->actingAs($agent)->postJson(route('reviews.store'), [
        'product_id' => reviewProduct($stranger->business_id)->id,
        'kind' => 'text',
        'text' => 'x',
    ])->assertJsonValidationErrors('product_id');

    $this->actingAs($agent)->post(route('reviews.store'), [
        'product_id' => $product->id,
        'kind' => 'screenshot',
        'files' => [UploadedFile::fake()->image('chat.jpg')],
    ], ['Accept' => 'application/json'])->assertCreated();

    $review = Review::withoutGlobalScopes()->firstOrFail();
    $file = ReviewFile::firstOrFail();

    $this->actingAs($agent)->get(route('reviews.files.show', $file))->assertOk();
    $this->actingAs($agent)->get(route('reviews.files.show', [$file, 'download' => 1]))->assertOk()->assertDownload();

    // The other business sees nothing of it.
    $this->actingAs($stranger)->get(route('reviews.files.show', $file))->assertNotFound();
    $this->actingAs($stranger)->delete(route('reviews.destroy', $review))->assertNotFound();
    $this->actingAs($stranger)->get(route('reviews.index'))
        ->assertInertia(fn ($page) => $page->has('reviews.data', 0)->where('counts.all', 0));

    // A guest gets no file either.
    auth()->logout();
    $this->get(route('reviews.files.show', $file))->assertRedirect(route('login'));
});

test('only confirmers and the platform staff reach the reviews, never the business admin', function () {
    $admin = makeBusinessUser();
    $product = reviewProduct($admin->business_id);

    $this->actingAs(superAdminIn($admin->business_id))->get(route('reviews.index'))->assertOk();
    $this->actingAs(confirmer($admin->business_id))->get(route('reviews.index'))->assertOk();

    $this->actingAs($admin)->get(route('reviews.index'))->assertForbidden();
    $this->actingAs($admin)->postJson(route('reviews.store'), ['product_id' => $product->id, 'kind' => 'text', 'text' => 'x'])->assertForbidden();

    foreach ([UserRole::FULFILMENT_AGENT, UserRole::CREATIVES_EDITOR] as $role) {
        $other = makeBusinessUser(['role' => $role, 'business_id' => $admin->business_id]);

        $this->actingAs($other)->get(route('reviews.index'))->assertForbidden();
        $this->actingAs($other)->postJson(route('reviews.store'), ['product_id' => $product->id, 'kind' => 'text', 'text' => 'x'])->assertForbidden();
    }
});

test('deleting a review deletes its files, and a confirmer may do it', function () {
    $admin = makeBusinessUser();
    $owner = superAdminIn($admin->business_id);
    $agent = confirmer($admin->business_id);
    $product = reviewProduct($admin->business_id);

    $this->actingAs($owner)->post(route('reviews.store'), [
        'product_id' => $product->id,
        'kind' => 'screenshot',
        'files' => [UploadedFile::fake()->image('chat.jpg')],
    ], ['Accept' => 'application/json'])->assertCreated();

    $review = Review::withoutGlobalScopes()->firstOrFail();
    $path = ReviewFile::firstOrFail()->path;

    // Added by the super admin, deleted by an agent: both may add and delete.
    $this->actingAs($agent)->delete(route('reviews.destroy', $review))->assertRedirect();

    expect(Review::withoutGlobalScopes()->count())->toBe(0)
        ->and(ReviewFile::count())->toBe(0);
    Storage::disk(ReviewFile::DISK)->assertMissing($path);
});

test('the details of a review can be corrected', function () {
    $agent = confirmer();
    $product = reviewProduct($agent->business_id);

    $this->actingAs($agent)->postJson(route('reviews.store'), ['product_id' => $product->id, 'kind' => 'text', 'text' => 'Zwin'])->assertCreated();
    $review = Review::withoutGlobalScopes()->firstOrFail();

    $this->actingAs($agent)->patch(route('reviews.update', $review), [
        'text' => 'Zwin bzaf',
        'customer_name' => 'Khadija',
        'customer_city' => 'Fès',
        'source' => 'instagram',
        'note' => '',
        'consent' => true,
    ])->assertSessionHasNoErrors()->assertRedirect();

    $review->refresh();

    expect($review->text)->toBe('Zwin bzaf')
        ->and($review->customer_name)->toBe('Khadija')
        ->and($review->source)->toBe('instagram')
        ->and($review->note)->toBeNull()
        ->and($review->consent)->toBeTrue();
});

test('the gallery filters by kind, product and words, and counts each kind', function () {
    $agent = confirmer();
    $hoodie = reviewProduct($agent->business_id, 'Hoodie');
    $serum = reviewProduct($agent->business_id, 'Serum');
    $save = fn (array $data) => $this->actingAs($agent)->post(route('reviews.store'), $data, ['Accept' => 'application/json'])->assertCreated();

    $save(['product_id' => $hoodie->id, 'kind' => 'text', 'text' => 'Très belle qualité', 'customer_name' => 'Nadia']);
    $save(['product_id' => $serum->id, 'kind' => 'text', 'text' => 'Peau nette', 'customer_name' => 'Hajar']);
    $save(['product_id' => $serum->id, 'kind' => 'screenshot', 'files' => [UploadedFile::fake()->image('a.jpg')], 'customer_name' => 'Sara']);

    $names = fn (array $query) => collect(
        $this->actingAs($agent)->get(route('reviews.index', $query))->viewData('page')['props']['reviews']['data']
    )->pluck('customer_name')->sort()->values()->all();

    expect($names([]))->toBe(['Hajar', 'Nadia', 'Sara'])
        ->and($names(['kind' => 'screenshot']))->toBe(['Sara'])
        ->and($names(['product_id' => $serum->id]))->toBe(['Hajar', 'Sara'])
        ->and($names(['search' => 'qualité']))->toBe(['Nadia'])
        ->and($names(['search' => 'hajar']))->toBe(['Hajar']);

    $this->actingAs($agent)->get(route('reviews.index', ['kind' => 'screenshot']))
        ->assertInertia(fn ($page) => $page
            // The chips count the whole gallery, not the filtered list.
            ->where('counts.all', 3)
            ->where('counts.text', 2)
            ->where('counts.screenshot', 1)
            ->where('products', fn ($products) => collect($products)->firstWhere('id', $serum->id)['reviews_count'] === 2));
});

test('a confirmer adds reviews only to the products of the stores assigned to him', function () {
    $agent = confirmer();
    $mine = makeStore($agent->business_id, ['name' => 'My store']);
    $other = makeStore($agent->business_id, ['name' => 'Other store']);
    AgentScope::create(['business_id' => $agent->business_id, 'user_id' => $agent->id, 'store_id' => $mine->id]);

    $inMine = reviewProduct($agent->business_id, 'Hoodie');
    $inMine->update(['store_id' => $mine->id]);
    $inOther = reviewProduct($agent->business_id, 'Sneakers');
    $inOther->update(['store_id' => $other->id]);
    // Added by hand: it belongs to no store, so it comes with every store.
    $byHand = reviewProduct($agent->business_id, 'Gift box');

    // The popup is offered his store, and only what he may pick.
    $this->actingAs($agent)->get(route('reviews.index'))
        ->assertInertia(fn ($page) => $page
            ->where('reviewStores', fn ($stores) => collect($stores)->pluck('id')->all() === [$mine->id])
            ->where('products', fn ($products) => collect($products)->where('can_review', true)->pluck('id')->sort()->values()->all()
                === collect([$inMine->id, $byHand->id])->sort()->values()->all()));

    $save = fn (int $productId, array $extra = []) => $this->actingAs($agent)->post(route('reviews.store'), [
        'product_id' => $productId,
        'kind' => 'text',
        'text' => 'Zwin bzaf',
        ...$extra,
    ], ['Accept' => 'application/json']);

    $save($inMine->id)->assertCreated();
    $save($byHand->id)->assertCreated();
    $save($inOther->id)->assertStatus(422)->assertJsonValidationErrors('product_id');

    // From an order of his own, the order's product is his to review.
    $order = makeOrder($agent->business_id, ['assigned_agent_id' => $agent->id]);
    OrderItem::create(['business_id' => $agent->business_id, 'order_id' => $order->id, 'product_id' => $inOther->id, 'product_name_snapshot' => 'Sneakers', 'quantity' => 1, 'unit_price' => 100]);

    $save($inOther->id, ['order_id' => $order->id])->assertCreated();

    // The super admin, working in the business, has every store.
    $this->actingAs(superAdminIn($agent->business_id))->get(route('reviews.index'))
        ->assertInertia(fn ($page) => $page
            ->where('reviewStores', fn ($stores) => count($stores) === 2)
            ->where('products', fn ($products) => collect($products)->every(fn ($product) => $product['can_review'] === true)));
});
