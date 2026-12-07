<?php

namespace App\Http\Controllers\Messages;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Http\Controllers\Controller;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use App\Services\Operations\Messages\MessageImage;
use App\Services\Operations\Messages\TeamChat;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Messages: conversations between two people.
 *
 * The page is one Inertia screen; everything after it is JSON, because a
 * chat asks for news every few seconds and a page visit each time would
 * throw away what the person is typing. There is no live connection: the
 * page asks "anything newer than message X?" (see feed()).
 *
 * Who may talk to whom, and who may read, is decided by TeamChat.
 *
 * The same page is served three times: inside a business (its own
 * conversations), in the account manager's own menu and in the super
 * admin's (the "wide" view: one's conversations of every business).
 * The JSON calls of a wide page say so with ?wide=1.
 */
class MessageController extends Controller
{
    /** Messages loaded at a time; older ones come as the reader scrolls up. */
    private const PAGE = 30;

    private const LIST_LIMIT = 200;

    public function __construct(
        private readonly TeamChat $chat,
        private readonly MessageImage $images,
    ) {}

    public function index(Request $request): Response
    {
        return $this->page($request, 'messages/index', wide: false);
    }

    /** The account manager's own menu: every business he looks after. */
    public function portfolio(Request $request): Response
    {
        return $this->page($request, 'manager/messages', wide: true);
    }

    /** The super admin's: account managers and the admins of every business. */
    public function platform(Request $request): Response
    {
        return $this->page($request, 'super-admin/messages', wide: true);
    }

    private function page(Request $request, string $component, bool $wide): Response
    {
        $user = $request->user();
        $wide = $this->chat->seesWide($user, $wide);

        return Inertia::render($component, [
            'me' => $this->person($user),
            'wide' => $wide,
            'conversations' => $this->conversations($user, 'mine', null, $wide),
            'contacts' => $this->chat->contacts($user, $wide)->map(fn (User $person) => $this->person($person, $wide))->values(),
            // Reading the team's conversations happens inside a business;
            // the super admin also reads everyone's from his own menu.
            'canOversee' => $this->canOversee($user, $wide),
            'canLinkOrders' => in_array($user->role, TeamChat::ORDER_ROLES, true),
            'limits' => [
                'imageBytes' => MessageImage::MAX_KILOBYTES * 1024,
                'imageSide' => MessageImage::MAX_SIDE,
                'length' => Message::MAX_LENGTH,
                'keepDays' => Message::KEEP_DAYS,
                'editMinutes' => Message::EDIT_MINUTES,
            ],
            'reactions' => Message::REACTIONS,
            // A link from elsewhere can open one person's conversation.
            'openWith' => $request->integer('with') ?: null,
            'now' => now()->toIso8601String(),
        ]);
    }

    /**
     * The news since the page last asked: the list of conversations, and
     * for the open conversation whatever is new or was changed.
     */
    public function feed(Request $request): JsonResponse
    {
        $user = $request->user();
        $wide = $this->wide($request);
        $scope = $request->string('scope')->toString() === 'team' && $this->canOversee($user, $wide) ? 'team' : 'mine';
        $search = $request->string('search')->trim()->toString() ?: null;
        $now = now();

        $payload = [
            'conversations' => $this->conversations($user, $scope, $search, $wide),
            'thread' => null,
        ];

        $conversation = $this->target($request, $user, $wide);

        if ($conversation !== null) {
            $after = $request->integer('after');
            $since = $this->since($request);

            $messages = $conversation->messages()
                ->with($this->messageRelations())
                ->where(fn (Builder $query) => $query
                    ->where('id', '>', $after)
                    // Edited or deleted since the last look.
                    ->when($since, fn (Builder $query) => $query->orWhere('updated_at', '>=', $since)))
                ->orderBy('id')
                ->limit(100)
                ->get();

            // The person is looking at the conversation: what arrived is read.
            if ($request->boolean('seen')) {
                $this->chat->markRead($user, $conversation);
            }

            $payload['thread'] = [
                'conversation_id' => $conversation->id,
                'messages' => $this->presentMessages($messages, $user, $conversation, $wide),
            ];
        }

        return response()->json([
            ...$payload,
            // After marking read, so the badge does not count what is on screen.
            'unread' => $this->chat->unread($user, $wide),
            'now' => $now->toIso8601String(),
        ]);
    }

    /**
     * One conversation: its latest messages, or the ones before `before`.
     * Asked by person (?user=) for one's own, by id (?conversation=) for
     * a conversation of the team being read.
     */
    public function thread(Request $request): JsonResponse
    {
        $user = $request->user();
        $wide = $this->wide($request);
        $before = $request->integer('before');

        if ($request->filled('user')) {
            $other = User::find($request->integer('user'));
            abort_if($other === null, 404);

            $place = $this->place($user, $other, $wide);
            $conversation = $this->chat->between($user, $other, $place);
            // Answering is open to whoever may talk; writing first is not
            // (the team does not write first to the account manager).
            $canWrite = $other->status === UserStatus::ACTIVE && ($conversation !== null
                ? $this->chat->canTalk($user, $other, $place)
                : $this->chat->canStart($user, $other, $place));

            // Nothing written yet, and nobody to write to: nothing to show.
            abort_if($conversation === null && ! $canWrite, 404);
            abort_if($conversation !== null && ! $this->chat->canRead($user, $conversation), 404);
        } else {
            $conversation = $this->find($request->integer('conversation'));
            abort_if($conversation === null || ! $this->chat->canRead($user, $conversation), 404);

            $other = $conversation->has($user) ? User::find($conversation->otherId($user)) : null;
            $canWrite = $other !== null
                && $this->chat->canTalk($user, $other, $conversation->business_id)
                && $other->status === UserStatus::ACTIVE;
        }

        if ($conversation === null) {
            return response()->json([
                'conversation' => null,
                'other' => $this->person($other, $wide),
                'messages' => [],
                'has_more' => false,
                'first_unread_id' => null,
                'can_write' => $canWrite,
                'can_link_orders' => $canWrite && ! $wide && $this->chat->canShareOrders($user, $other),
                'now' => now()->toIso8601String(),
            ]);
        }

        $messages = $conversation->messages()
            ->with($this->messageRelations())
            ->when($before, fn (Builder $query) => $query->where('id', '<', $before))
            ->orderByDesc('id')
            ->limit(self::PAGE + 1)
            ->get();

        $hasMore = $messages->count() > self::PAGE;
        $messages = $messages->take(self::PAGE)->reverse()->values();

        $firstUnread = null;

        if (! $before && $conversation->has($user)) {
            $firstUnread = $conversation->messages()
                ->where('id', '>', $conversation->lastReadId($user))
                ->where('sender_id', '!=', $user->id)
                ->whereNull('deleted_at')
                ->min('id');

            $this->chat->markRead($user, $conversation);
        }

        $conversation->load(['userLow', 'userHigh']);

        return response()->json([
            'conversation' => $this->presentConversation($conversation, $user, withPreview: false, wide: $wide),
            'other' => $other ? $this->person($other, $wide) : null,
            'messages' => $this->presentMessages(new EloquentCollection($messages->all()), $user, $conversation, $wide),
            'has_more' => $hasMore,
            'first_unread_id' => $firstUnread,
            'can_write' => $canWrite,
            // Orders are sent from inside their business, where they open.
            'can_link_orders' => $canWrite && ! $wide && $other !== null && $this->chat->canShareOrders($user, $other),
            'unread' => $this->chat->unread($user, $wide),
            'now' => now()->toIso8601String(),
        ]);
    }

    /**
     * Send a message to a person. The conversation is created with the
     * first message, so an empty one never exists.
     */
    public function send(Request $request, User $recipient): JsonResponse
    {
        $user = $request->user();
        $wide = $this->wide($request);
        $businessId = $this->place($user, $recipient, $wide);

        abort_unless($this->chat->canTalk($user, $recipient, $businessId), 403);
        // The first message needs the right to write first.
        abort_unless(
            $this->chat->canStart($user, $recipient, $businessId) || $this->chat->between($user, $recipient, $businessId) !== null,
            403,
        );
        abort_unless($recipient->status === UserStatus::ACTIVE, 403, __('This person no longer works here.'));

        $data = $request->validate([
            'body' => ['nullable', 'string', 'max:'.Message::MAX_LENGTH],
            'image' => ['nullable', 'file', 'max:'.MessageImage::MAX_KILOBYTES, 'mimes:'.implode(',', MessageImage::EXTENSIONS)],
            'reply_to_id' => ['nullable', 'integer'],
            'order_id' => ['nullable', 'integer'],
        ], [
            'image.max' => __('This photo is too large. The limit is :size MB.', ['size' => MessageImage::MAX_KILOBYTES / 1024]),
            'image.mimes' => __('Only photos (JPG, PNG, WebP).'),
            'image.uploaded' => __('This photo is too large. The limit is :size MB.', ['size' => MessageImage::MAX_KILOBYTES / 1024]),
        ]);

        $body = trim((string) ($data['body'] ?? ''));
        $body = $body === '' ? null : $body;
        $file = $request->file('image');
        $order = null;

        if (! empty($data['order_id'])) {
            $order = Order::find($data['order_id']);

            // Orders never reach delivery or fulfilment, a confirmation
            // agent sends only an order of his own, and an order stays in
            // the conversations of its own business.
            if (
                $order === null
                || $order->business_id !== $businessId
                || ! $this->chat->canShareOrders($user, $recipient)
                || ! $this->chat->canOpenOrder($user, $order)
            ) {
                throw ValidationException::withMessages(['order_id' => __('This order cannot be sent here.')]);
            }
        }

        if ($body === null && $file === null && $order === null) {
            throw ValidationException::withMessages(['body' => __('Write a message or add a photo.')]);
        }

        $conversation = $this->chat->between($user, $recipient, $businessId, create: true);

        $replyTo = empty($data['reply_to_id'])
            ? null
            : $conversation->messages()->whereKey($data['reply_to_id'])->value('id');

        $image = $file ? $this->images->store($file, $businessId) : [];

        try {
            $message = DB::transaction(function () use ($conversation, $user, $body, $replyTo, $order, $image) {
                $message = $conversation->messages()->create([
                    'sender_id' => $user->id,
                    'body' => $body,
                    'reply_to_id' => $replyTo,
                    'order_id' => $order?->id,
                    ...$image,
                ]);

                // What I send, I have read.
                $conversation->update([
                    'last_message_at' => $message->created_at,
                    $conversation->readColumn($user) => $message->id,
                ]);

                return $message;
            });
        } catch (\Throwable $exception) {
            // The row rolled back; do not leave its photo behind.
            if ($image !== []) {
                Storage::disk(Message::DISK)->delete($image['image_path']);
            }

            throw $exception;
        }

        $message->load($this->messageRelations());
        $conversation->load(['userLow', 'userHigh', 'latestMessage']);

        return response()->json([
            'message' => $this->presentMessages(new EloquentCollection([$message]), $user, $conversation, $wide)[0],
            'conversation' => $this->presentConversation($conversation, $user, wide: $wide),
        ], 201);
    }

    /**
     * Correct the text of one's own message, for a few minutes after it
     * was sent. What was first written stays in the database.
     */
    public function edit(Request $request, Message $message): JsonResponse
    {
        $user = $request->user();
        $conversation = $this->conversationOf($message, $user);

        abort_unless($conversation->has($user) && $message->sender_id === $user->id, 403);

        if (! $message->editableBy($user)) {
            throw ValidationException::withMessages([
                'body' => __('A message can be edited for :minutes minutes after it is sent.', ['minutes' => Message::EDIT_MINUTES]),
            ]);
        }

        $data = $request->validate(['body' => ['required', 'string', 'max:'.Message::MAX_LENGTH]]);
        $body = trim($data['body']);

        if ($body === '') {
            throw ValidationException::withMessages(['body' => __('Write a message or add a photo.')]);
        }

        if ($body !== $message->body) {
            $message->update([
                'original_body' => $message->original_body ?? $message->body,
                'body' => $body,
                'edited_at' => now(),
            ]);
        }

        $message->load($this->messageRelations());

        return response()->json([
            'message' => $this->presentMessages(new EloquentCollection([$message]), $user, $conversation, $this->wide($request))[0],
        ]);
    }

    /**
     * React to a message with an emoji, as one of the conversation's two
     * people. One reaction per person: another emoji replaces it, the same
     * one takes it back. Touching the message brings the change to the
     * other side with the next feed.
     */
    public function react(Request $request, Message $message): JsonResponse
    {
        $user = $request->user();
        $conversation = $this->conversationOf($message, $user);

        abort_unless($conversation->has($user) && ! $message->isDeleted(), 403);

        $emoji = $request->validate([
            'emoji' => ['required', 'string', 'in:'.implode(',', Message::REACTIONS)],
        ])['emoji'];

        DB::transaction(function () use ($message, $user, $emoji) {
            $current = MessageReaction::where('message_id', $message->id)->where('user_id', $user->id)->first();

            if ($current?->emoji === $emoji) {
                $current->delete();
            } elseif ($current !== null) {
                $current->update(['emoji' => $emoji]);
            } else {
                MessageReaction::create(['message_id' => $message->id, 'user_id' => $user->id, 'emoji' => $emoji]);
            }

            $message->touch();
        });

        $message->load($this->messageRelations());

        return response()->json([
            'message' => $this->presentMessages(new EloquentCollection([$message]), $user, $conversation, $this->wide($request))[0],
        ]);
    }

    /**
     * Delete a message: one's own, or any message of a conversation one
     * moderates (see TeamChat). The thread keeps a "deleted" line in its
     * place.
     */
    public function destroy(Request $request, Message $message): JsonResponse
    {
        $user = $request->user();
        $conversation = $this->conversationOf($message, $user);

        abort_unless(
            $conversation->has($user) && ($message->sender_id === $user->id || $this->chat->moderates($user, $conversation)),
            403,
        );

        if (! $message->isDeleted()) {
            $path = $message->image_path;

            $message->update([
                'deleted_at' => now(),
                'deleted_by' => $user->id,
                'image_path' => null,
                'image_mime' => null,
                'image_size' => null,
                'image_width' => null,
                'image_height' => null,
            ]);

            $message->reactions()->delete();

            if ($path !== null) {
                Storage::disk(Message::DISK)->delete($path);
            }
        }

        $message->load($this->messageRelations());

        return response()->json([
            'message' => $this->presentMessages(new EloquentCollection([$message]), $user, $conversation)[0],
        ]);
    }

    /**
     * Serve the photo of a message to someone who can read its conversation.
     */
    public function image(Request $request, Message $message): BinaryFileResponse
    {
        $this->conversationOf($message, $request->user());

        abort_if($message->isDeleted() || $message->image_path === null, 404);

        $disk = Storage::disk(Message::DISK);
        abort_unless($disk->exists($message->image_path), 404);

        $headers = [
            'Content-Type' => $message->image_mime ?: 'application/octet-stream',
            // Only this person's browser may keep it.
            'Cache-Control' => 'private, max-age=86400',
        ];

        if ($request->boolean('download')) {
            $extension = pathinfo($message->image_path, PATHINFO_EXTENSION);

            return response()->download($disk->path($message->image_path), "photo-{$message->id}.{$extension}", $headers);
        }

        return response()->file($disk->path($message->image_path), $headers);
    }

    /**
     * Orders this person can send in a conversation: the latest, or the
     * ones matching a reference.
     */
    public function orders(Request $request): JsonResponse
    {
        $user = $request->user();

        abort_unless(in_array($user->role, TeamChat::ORDER_ROLES, true), 403);

        $search = $request->string('search')->trim()->toString();

        $orders = Order::query()
            ->where('business_id', $user->business_id)
            ->when($user->role === UserRole::CONFIRMATION_AGENT, fn (Builder $query) => $query->where('assigned_agent_id', $user->id))
            ->when($search !== '', fn (Builder $query) => $query->where('reference', 'like', '%'.$this->escapeLike($search).'%'))
            ->latest('ordered_at')
            ->latest('id')
            ->limit(8)
            ->get();

        return response()->json([
            'orders' => $orders->map(fn (Order $order) => $this->orderCard($order, $user))->values(),
        ]);
    }

    /**
     * How many messages are waiting, for the menu.
     */
    public function unread(Request $request): JsonResponse
    {
        return response()->json(['unread' => $this->chat->unread($request->user(), $this->wide($request))]);
    }

    /**
     * The conversation the page has open, when the reader may read it.
     */
    private function target(Request $request, User $user, bool $wide): ?Conversation
    {
        if ($request->filled('user')) {
            $other = User::find($request->integer('user'));

            $conversation = $other ? $this->chat->between($user, $other, $this->place($user, $other, $wide)) : null;

            return $conversation !== null && $this->chat->canRead($user, $conversation) ? $conversation : null;
        }

        if ($request->filled('conversation')) {
            $conversation = $this->find($request->integer('conversation'));

            return $conversation !== null && $this->chat->canRead($user, $conversation) ? $conversation : null;
        }

        return null;
    }

    /**
     * The conversation of a message, or a 404 for someone who cannot
     * read it.
     */
    private function conversationOf(Message $message, User $user): Conversation
    {
        $conversation = $this->find($message->conversation_id);

        abort_if($conversation === null || ! $this->chat->canRead($user, $conversation), 404);

        return $conversation;
    }

    /**
     * A conversation by id, in whatever business: the reader's open
     * business must not hide his own conversation of another one.
     * Whether he may read it is canRead()'s to say, always asked next.
     */
    private function find(int $id): ?Conversation
    {
        return Conversation::withoutGlobalScope(BusinessScope::class)->find($id);
    }

    /**
     * Whether the list offers the conversations one reads without taking
     * part: a business's, inside it; every one, for the super admin's own
     * menu.
     */
    private function canOversee(User $user, bool $wide): bool
    {
        return $wide ? $this->chat->overseesPlatform($user) : $this->chat->oversees($user);
    }

    /** Whether this call comes from a wide page. */
    private function wide(Request $request): bool
    {
        return $this->chat->seesWide($request->user(), $request->boolean('wide'));
    }

    /**
     * The business a conversation with this person lives in: the one
     * the reader is working in, or in the wide view the pair's own.
     */
    private function place(User $user, User $other, bool $wide): ?int
    {
        return $wide ? $this->chat->businessOf($user, $other) : $user->business_id;
    }

    private function since(Request $request): ?Carbon
    {
        $value = $request->string('since')->toString();

        if ($value === '') {
            return null;
        }

        try {
            // A second of slack: two clocks never tick together.
            return Carbon::parse($value)->subSecond();
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * The list of conversations: one's own, or the team's for an overseer.
     *
     * @return array<int, array<string, mixed>>
     */
    private function conversations(User $user, string $scope, ?string $search, bool $wide = false): array
    {
        $query = $scope === 'team'
            ? $this->chat->overseen($user)
            : $this->chat->inbox($user, $wide);

        if ($search !== null) {
            $like = '%'.$this->escapeLike($search).'%';

            $query->where(fn (Builder $query) => $query
                ->whereHas('userLow', fn (Builder $query) => $query->whereKeyNot($user->id)->where('name', 'like', $like))
                ->orWhereHas('userHigh', fn (Builder $query) => $query->whereKeyNot($user->id)->where('name', 'like', $like))
                ->orWhereHas('messages', fn (Builder $query) => $query->whereNull('deleted_at')->where('body', 'like', $like)));
        }

        return $query
            ->whereNotNull('last_message_at')
            ->with([
                'userLow',
                'userHigh',
                // The preview names the order, whichever business is open.
                'latestMessage.order' => fn ($query) => $query->withoutGlobalScope(BusinessScope::class)->select(['id', 'business_id', 'reference']),
                ...($wide ? ['business:id,name'] : []),
            ])
            ->withCount(['messages as unread_count' => fn (Builder $query) => $query
                ->where('sender_id', '!=', $user->id)
                ->whereNull('deleted_at')
                ->whereRaw(
                    'messages.id > (case when conversations.user_low_id = ? then conversations.low_last_read_id else conversations.high_last_read_id end)',
                    [$user->id],
                )])
            ->orderByDesc('last_message_at')
            ->orderByDesc('id')
            ->limit(self::LIST_LIMIT)
            ->get()
            ->map(fn (Conversation $conversation) => $this->presentConversation($conversation, $user, wide: $wide))
            ->all();
    }

    /**
     * @return array<string, mixed>
     */
    private function presentConversation(Conversation $conversation, User $viewer, bool $withPreview = true, bool $wide = false): array
    {
        $mine = $conversation->has($viewer);
        $people = collect([$conversation->userLow, $conversation->userHigh])->filter();
        $other = $mine ? $people->first(fn (User $person) => $person->id !== $viewer->id) : null;
        $latest = $withPreview ? $conversation->latestMessage : null;

        return [
            'id' => $conversation->id,
            'mine' => $mine,
            // One's own conversation is named after the other person; a
            // conversation being read is named after both.
            'other' => $other ? $this->person($other, $wide, $conversation) : null,
            'people' => $mine ? [] : $people->map(fn (User $person) => $this->person($person, $wide, $conversation))->values()->all(),
            'unread' => $mine ? (int) ($conversation->unread_count ?? 0) : 0,
            'last_message_at' => $conversation->last_message_at?->toIso8601String(),
            'preview' => $latest ? [
                'sender_id' => $latest->sender_id,
                'deleted' => $latest->isDeleted(),
                'body' => $latest->isDeleted() ? null : $latest->body,
                'image' => ! $latest->isDeleted() && $latest->image_path !== null,
                'order' => $latest->isDeleted() ? null : $latest->order?->reference,
            ] : null,
        ];
    }

    /**
     * In the wide view a business's own person comes with the name of the
     * business: the same list holds people of several.
     *
     * @return array{id: int, name: string, role: string, avatar: string|null, city: string|null, business: string|null, active: bool}
     */
    private function person(User $user, bool $wide = false, ?Conversation $conversation = null): array
    {
        $business = null;

        if ($wide && in_array($user->role, TeamChat::TEAM_ROLES, true)) {
            $business = $conversation !== null && $conversation->relationLoaded('business')
                ? $conversation->business?->name
                : $user->business?->name;
        }

        return [
            'id' => $user->id,
            'name' => $user->name,
            'role' => $user->role->value,
            'avatar' => $user->avatar,
            'business' => $business,
            'active' => $user->status === UserStatus::ACTIVE,
        ];
    }

    /**
     * @return list<string>
     */
    private function messageRelations(): array
    {
        return ['replyTo', 'order', 'reactions.user:id,name'];
    }

    /**
     * @param  EloquentCollection<int, Message>  $messages
     * @return array<int, array<string, mixed>>
     */
    private function presentMessages(EloquentCollection $messages, User $viewer, Conversation $conversation, bool $wide = false): array
    {
        $participant = $conversation->has($viewer);
        $seesOrders = in_array($viewer->role, TeamChat::ORDER_ROLES, true);
        $moderates = $messages->isNotEmpty() && $this->chat->moderates($viewer, $conversation);

        // In the wide view the order's business may not be the open one:
        // the card still shows, it only does not open (see orderCard).
        if ($wide && $seesOrders) {
            $messages->load(['order' => fn ($query) => $query->withoutGlobalScope(BusinessScope::class)]);
        }

        return $messages->map(function (Message $message) use ($viewer, $participant, $seesOrders, $moderates) {
            $deleted = $message->isDeleted();
            $mine = $message->sender_id === $viewer->id;
            $reply = $message->replyTo;
            $editable = $participant && $message->editableBy($viewer);

            return [
                'id' => $message->id,
                'sender_id' => $message->sender_id,
                'body' => $deleted ? null : $message->body,
                'deleted' => $deleted,
                'edited' => ! $deleted && $message->edited_at !== null,
                'created_at' => $message->created_at?->toIso8601String(),
                'image' => $deleted || $message->image_path === null ? null : [
                    'url' => route('messages.items.image', $message),
                    'width' => $message->image_width,
                    'height' => $message->image_height,
                ],
                'order' => $deleted || ! $seesOrders || $message->order === null ? null : $this->orderCard($message->order, $viewer),
                'reply_to' => $reply === null ? null : [
                    'id' => $reply->id,
                    'sender_id' => $reply->sender_id,
                    'deleted' => $reply->isDeleted(),
                    'body' => $reply->isDeleted() ? null : $reply->body,
                    'image' => ! $reply->isDeleted() && $reply->image_path !== null,
                ],
                // Seconds left to edit, counted here: the reader's clock
                // may be wrong.
                'edit_seconds' => $editable
                    ? max(0, (int) now()->diffInSeconds($message->created_at->copy()->addMinutes(Message::EDIT_MINUTES), false))
                    : 0,
                'can_delete' => $participant && ! $deleted && ($mine || $moderates),
                'can_react' => $participant && ! $deleted,
                // Grouped by emoji, in the order they were first given.
                'reactions' => $deleted ? [] : $message->reactions
                    ->sortBy('id')
                    ->groupBy('emoji')
                    ->map(fn ($group, $emoji) => [
                        'emoji' => (string) $emoji,
                        'count' => $group->count(),
                        'mine' => $group->contains('user_id', $viewer->id),
                        'names' => $group->map(fn (MessageReaction $reaction) => $reaction->user_id === $viewer->id
                            ? __('You')
                            : ($reaction->user?->name ?? ''))->values()->all(),
                    ])
                    ->values()
                    ->all(),
            ];
        })->values()->all();
    }

    /**
     * An order as it travels in a conversation. The customer's name shows
     * only to someone who could open the order anyway.
     *
     * @return array<string, mixed>
     */
    private function orderCard(Order $order, User $viewer): array
    {
        // Opening needs the order's business to be the open one.
        $canOpen = $this->chat->canOpenOrder($viewer, $order);
        // An account manager reads a conversation only in a business he
        // looks after: the name is his to see even from his own menu.
        $knows = $canOpen || $viewer->role === UserRole::ACCOUNT_MANAGER;

        return [
            'id' => $order->id,
            'reference' => $order->reference ?? '#'.$order->id,
            'customer' => $knows ? $order->customer_name : null,
            'city' => $order->customer_city,
            'total' => (float) $order->total_amount,
            'confirmation_status' => $order->confirmation_status?->value,
            'delivery_status' => $order->delivery_status?->value,
            'can_open' => $canOpen,
        ];
    }

    private function escapeLike(string $value): string
    {
        return addcslashes($value, '%_\\');
    }
}
