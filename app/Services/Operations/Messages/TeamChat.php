<?php

namespace App\Services\Operations\Messages;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Business;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\Order;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;

/**
 * The rules of team messages: who can talk to whom, who can read what.
 *
 *  - Admin ↔ everyone in his team.
 *  - Team members ↔ each other.
 *  - Account manager ↔ the business's admins only. The team cannot
 *    reach him.
 *  - The admin, and the account manager working in the business, can
 *    read the conversations of the team without taking part in them.
 *  - Creatives editors and the super admin are not part of it.
 *
 * Every screen and every write goes through here, so the rules live in
 * one place.
 */
class TeamChat
{
    /** The business's own people who use messages. */
    public const TEAM_ROLES = [
        UserRole::ADMIN,
        UserRole::CONFIRMATION_AGENT,
        UserRole::FULFILMENT_AGENT,
        UserRole::DELIVERY_GUY,
    ];

    /** Who may send, see and open an order inside a conversation. */
    public const ORDER_ROLES = [
        UserRole::ADMIN,
        UserRole::ACCOUNT_MANAGER,
        UserRole::CONFIRMATION_AGENT,
    ];

    public function uses(User $user): bool
    {
        return $user->role === UserRole::ACCOUNT_MANAGER || in_array($user->role, self::TEAM_ROLES, true);
    }

    /** Whether this person belongs to the business's own team. */
    private function isTeamMember(User $user, int $businessId): bool
    {
        return in_array($user->role, self::TEAM_ROLES, true) && $user->business_id === $businessId;
    }

    /** Whether this account manager is the one looking after the business. */
    private function manages(User $user, int $businessId): bool
    {
        return $user->role === UserRole::ACCOUNT_MANAGER
            && Business::whereKey($businessId)->where('account_manager_id', $user->id)->exists();
    }

    /**
     * Whether these two may write to each other in this business.
     */
    public function canTalk(User $one, User $other, int $businessId): bool
    {
        if ($one->id === $other->id) {
            return false;
        }

        foreach ([[$one, $other], [$other, $one]] as [$manager, $person]) {
            if ($manager->role === UserRole::ACCOUNT_MANAGER) {
                return $person->role === UserRole::ADMIN
                    && $person->business_id === $businessId
                    && $this->manages($manager, $businessId);
            }
        }

        return $this->isTeamMember($one, $businessId) && $this->isTeamMember($other, $businessId);
    }

    /**
     * The people this person can start a conversation with, in the
     * business he is working in.
     *
     * @return Collection<int, User>
     */
    public function contacts(User $user): Collection
    {
        $businessId = $user->business_id;

        if ($businessId === null || ! $this->uses($user)) {
            return collect();
        }

        $team = User::query()
            ->where('business_id', $businessId)
            ->where('status', UserStatus::ACTIVE->value)
            ->whereKeyNot($user->id)
            ->orderBy('name');

        if ($user->role === UserRole::ACCOUNT_MANAGER) {
            return $this->manages($user, $businessId)
                ? $team->where('role', UserRole::ADMIN->value)->get()
                : collect();
        }

        $people = $team->whereIn('role', array_map(fn (UserRole $role) => $role->value, self::TEAM_ROLES))->get();

        if ($user->role === UserRole::ADMIN) {
            $manager = Business::find($businessId)?->accountManager;

            if ($manager !== null && $manager->status === UserStatus::ACTIVE) {
                $people->push($manager);
            }
        }

        return $people;
    }

    /**
     * Whether this person reads the team's conversations: the admin, and
     * the account manager working in the business.
     */
    public function oversees(User $user): bool
    {
        return $user->role->runsBusiness() && $user->business_id !== null;
    }

    /**
     * The conversations an overseer reads without taking part: every
     * conversation of the business between two of its own people.
     *
     * @return Builder<Conversation>
     */
    public function overseen(User $user): Builder
    {
        $notManager = fn (Builder $query) => $query->where('role', '!=', UserRole::ACCOUNT_MANAGER->value);

        return Conversation::query()
            ->where('business_id', $user->business_id)
            ->where('user_low_id', '!=', $user->id)
            ->where('user_high_id', '!=', $user->id)
            ->whereHas('userLow', $notManager)
            ->whereHas('userHigh', $notManager);
    }

    public function canRead(User $user, Conversation $conversation): bool
    {
        if ($conversation->business_id !== $user->business_id) {
            return false;
        }

        if ($conversation->has($user)) {
            return true;
        }

        return $this->oversees($user) && $this->overseen($user)->whereKey($conversation->id)->exists();
    }

    /**
     * The conversation between two people, if they have one.
     */
    public function between(User $one, User $other, int $businessId, bool $create = false): ?Conversation
    {
        $pair = [
            'business_id' => $businessId,
            'user_low_id' => min($one->id, $other->id),
            'user_high_id' => max($one->id, $other->id),
        ];

        return $create
            ? Conversation::createOrFirst($pair)
            : Conversation::where($pair)->first();
    }

    /**
     * Whether an order may travel in a conversation between these two:
     * orders are for the account manager, the admin and the confirmation
     * agents, never for delivery or fulfilment.
     */
    public function canShareOrders(User $one, User $other): bool
    {
        return in_array($one->role, self::ORDER_ROLES, true) && in_array($other->role, self::ORDER_ROLES, true);
    }

    /**
     * Whether this person may open the order itself. A confirmation agent
     * opens the orders assigned to him, as everywhere else.
     */
    public function canOpenOrder(User $user, Order $order): bool
    {
        if ($order->business_id !== $user->business_id) {
            return false;
        }

        if ($user->role->runsBusiness()) {
            return true;
        }

        return $user->role === UserRole::CONFIRMATION_AGENT && $order->assigned_agent_id === $user->id;
    }

    /**
     * Messages waiting for this person, in the business he is working in.
     */
    public function unread(User $user): int
    {
        if ($user->business_id === null) {
            return 0;
        }

        return $this->waiting($user)->where('conversations.business_id', $user->business_id)->count();
    }

    /**
     * Messages waiting for this person, per business. An account manager
     * has conversations in several.
     *
     * @return Collection<int, int>
     */
    public function unreadByBusiness(User $user): Collection
    {
        return $this->waiting($user)
            ->selectRaw('conversations.business_id as business_id, count(*) as total')
            ->groupBy('conversations.business_id')
            ->pluck('total', 'business_id')
            ->map(fn ($total) => (int) $total);
    }

    /**
     * @return Builder<Message>
     */
    private function waiting(User $user): Builder
    {
        return Message::query()
            ->join('conversations', 'conversations.id', '=', 'messages.conversation_id')
            ->where(fn ($query) => $query
                ->where('conversations.user_low_id', $user->id)
                ->orWhere('conversations.user_high_id', $user->id))
            ->where('messages.sender_id', '!=', $user->id)
            ->whereNull('messages.deleted_at')
            ->whereRaw(
                'messages.id > (case when conversations.user_low_id = ? then conversations.low_last_read_id else conversations.high_last_read_id end)',
                [$user->id],
            );
    }

    /**
     * Mark everything in the conversation as read by this person.
     */
    public function markRead(User $user, Conversation $conversation): void
    {
        if (! $conversation->has($user)) {
            return;
        }

        $latest = (int) $conversation->messages()->max('id');

        if ($latest > $conversation->lastReadId($user)) {
            // A plain update: reading is not a change to the conversation.
            Conversation::withoutGlobalScopes()->whereKey($conversation->id)->update([$conversation->readColumn($user) => $latest]);
            $conversation->setAttribute($conversation->readColumn($user), $latest);
        }
    }

    /**
     * Remove every conversation of a person, with the photos. Called when
     * the person is deleted.
     */
    public function forget(User $user): void
    {
        $conversations = Conversation::withoutGlobalScopes()
            ->where(fn ($query) => $query->where('user_low_id', $user->id)->orWhere('user_high_id', $user->id))
            ->pluck('id');

        if ($conversations->isEmpty()) {
            return;
        }

        $paths = Message::whereIn('conversation_id', $conversations)->whereNotNull('image_path')->pluck('image_path')->all();

        Conversation::withoutGlobalScopes()->whereKey($conversations)->delete();
        Message::whereIn('conversation_id', $conversations)->delete();
        Storage::disk(Message::DISK)->delete($paths);
    }

    /**
     * Remove messages older than the keeping period, with their photos,
     * then the conversations left empty. Returns how many messages went.
     */
    public function prune(): int
    {
        $limit = now()->subDays(Message::KEEP_DAYS);
        $removed = 0;

        Message::where('created_at', '<', $limit)->chunkById(500, function ($messages) use (&$removed) {
            $paths = $messages->pluck('image_path')->filter()->all();

            Message::whereKey($messages->modelKeys())->delete();
            Storage::disk(Message::DISK)->delete($paths);

            $removed += $messages->count();
        });

        Conversation::withoutGlobalScopes()
            ->whereDoesntHave('messages')
            ->where('created_at', '<', now()->subDay())
            ->delete();

        return $removed;
    }
}
