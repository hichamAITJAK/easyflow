<?php

namespace App\Services\Operations\Messages;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Business;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * The rules of team messages: who can talk to whom, who can read what.
 *
 *  - The business admin has no messages at all: he neither writes nor
 *    reads, and nobody can write to him.
 *  - Team members (confirmation and fulfilment agents) ↔ each other.
 *  - Account manager ↔ everyone in the team of a business he looks
 *    after. He writes first, and they answer (see canStart()).
 *  - Super admin ↔ every account manager. The teams cannot reach him.
 *  - The account manager working in the business can read the
 *    conversations of the team without taking part in them. Nobody else
 *    reads a conversation with the account manager or the super admin
 *    but its two people.
 *  - The super admin, with a business open, reads every conversation of
 *    that business (the account manager's included) without taking part.
 *  - Creatives editors are not part of it.
 *
 * A conversation belongs to the business of whichever of the two is a
 * business's own person. Between the super admin and an account manager
 * it belongs to none.
 *
 * Two views exist. Inside a business, a person sees the conversations of
 * that business. From his own menu ("wide"), an account manager sees his
 * conversations of every business he looks after, and the super admin
 * sees all of his. With no business open, the super admin has only the
 * wide view, and there reads every conversation of the platform, of
 * every business, without taking part ("Everyone").
 *
 * Every screen and every write goes through here, so the rules live in
 * one place.
 */
class TeamChat
{
    /** The business's own people who use messages: not its admin. */
    public const TEAM_ROLES = [
        UserRole::CONFIRMATION_AGENT,
        UserRole::FULFILMENT_AGENT,
    ];

    /** Platform staff: they belong to no business. */
    public const STAFF_ROLES = [
        UserRole::SUPER_ADMIN,
        UserRole::ACCOUNT_MANAGER,
    ];

    /** Who may send, see and open an order inside a conversation. */
    public const ORDER_ROLES = [
        UserRole::ACCOUNT_MANAGER,
        UserRole::CONFIRMATION_AGENT,
    ];

    public function uses(User $user): bool
    {
        return in_array($user->role, self::STAFF_ROLES, true) || in_array($user->role, self::TEAM_ROLES, true);
    }

    /**
     * Whether this person has the wide view: his conversations of every
     * business at once. The super admin has no other.
     */
    public function seesWide(User $user, bool $asked): bool
    {
        if ($user->role === UserRole::SUPER_ADMIN) {
            return $asked || $user->business_id === null;
        }

        return $asked && $user->role === UserRole::ACCOUNT_MANAGER;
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
     * The business a conversation between these two belongs to: the one
     * of whichever is a business's own person. None for two of the
     * platform's staff.
     */
    public function businessOf(User $one, User $other): ?int
    {
        foreach ([$one, $other] as $person) {
            if (in_array($person->role, self::TEAM_ROLES, true)) {
                return $person->business_id;
            }
        }

        return null;
    }

    /**
     * Whether these two may write to each other, in this business or,
     * with none given, as platform staff.
     */
    public function canTalk(User $one, User $other, ?int $businessId): bool
    {
        if ($one->id === $other->id) {
            return false;
        }

        foreach ([[$one, $other], [$other, $one]] as [$owner, $person]) {
            if ($owner->role === UserRole::SUPER_ADMIN) {
                return $person->role === UserRole::ACCOUNT_MANAGER && $businessId === null;
            }
        }

        if ($businessId === null) {
            return false;
        }

        foreach ([[$one, $other], [$other, $one]] as [$manager, $person]) {
            if ($manager->role === UserRole::ACCOUNT_MANAGER) {
                return $this->isTeamMember($person, $businessId) && $this->manages($manager, $businessId);
            }
        }

        return $this->isTeamMember($one, $businessId) && $this->isTeamMember($other, $businessId);
    }

    /**
     * Whether this person may write first to the other. Everyone who may
     * talk may, but for the team towards the account manager: he is not
     * one of their colleagues, so he writes first and they answer.
     */
    public function canStart(User $user, User $other, ?int $businessId): bool
    {
        if (! $this->canTalk($user, $other, $businessId)) {
            return false;
        }

        return $other->role !== UserRole::ACCOUNT_MANAGER
            || ! in_array($user->role, self::TEAM_ROLES, true);
    }

    /**
     * The people this person can start a conversation with: in the
     * business he is working in, or in the wide view everyone he can
     * reach.
     *
     * @return Collection<int, User>
     */
    public function contacts(User $user, bool $wide = false): Collection
    {
        if (! $this->uses($user)) {
            return collect();
        }

        $active = fn () => User::query()
            ->where('status', UserStatus::ACTIVE->value)
            ->whereKeyNot($user->id)
            ->orderBy('name');

        $owners = fn () => $active()->where('role', UserRole::SUPER_ADMIN->value)->get();

        if ($user->role === UserRole::SUPER_ADMIN) {
            // Only the account managers; inside a business he only reads.
            return $wide ? $active()->where('role', UserRole::ACCOUNT_MANAGER->value)->get() : collect();
        }

        $teamRoles = array_map(fn (UserRole $role) => $role->value, self::TEAM_ROLES);

        if ($wide && $user->role === UserRole::ACCOUNT_MANAGER) {
            return $owners()->concat(
                $active()
                    ->whereIn('role', $teamRoles)
                    ->whereIn('business_id', $this->managedIds($user))
                    ->with('business:id,name')
                    ->get(),
            );
        }

        $businessId = $user->business_id;

        if ($businessId === null) {
            return collect();
        }

        $team = $active()->where('business_id', $businessId)->whereIn('role', $teamRoles);

        if ($user->role === UserRole::ACCOUNT_MANAGER) {
            return $this->manages($user, $businessId) ? $team->get() : collect();
        }

        return $team->get();
    }

    /**
     * The conversations this person takes part in: of the business he is
     * working in, or in the wide view of everywhere he may still read.
     *
     * @return Builder<Conversation>
     */
    public function inbox(User $user, bool $wide = false): Builder
    {
        $query = Conversation::withoutGlobalScope(BusinessScope::class)->of($user);

        if (! $this->seesWide($user, $wide)) {
            // No business open, nothing to list.
            return $query->where('business_id', $user->business_id ?? 0);
        }

        if ($user->role === UserRole::ACCOUNT_MANAGER) {
            // A business given to another manager takes its conversations
            // out of his sight.
            $query->where(fn (Builder $query) => $query
                ->whereNull('business_id')
                ->orWhereIn('business_id', $this->managedIds($user)));
        }

        return $query;
    }

    /**
     * Whether this person reads the team's conversations: the platform
     * staff (account manager, super admin) working in the business. The
     * super admin with no business open reads everyone's.
     */
    public function oversees(User $user): bool
    {
        return $this->overseesPlatform($user)
            || (in_array($user->role, self::STAFF_ROLES, true) && $user->business_id !== null);
    }

    /** The super admin, no business open: every conversation is his to read. */
    public function overseesPlatform(User $user): bool
    {
        return $user->role === UserRole::SUPER_ADMIN && $user->business_id === null;
    }

    /**
     * The conversations an overseer reads without taking part: every
     * conversation of the business between two of its own people. The
     * super admin reads the account manager's ones too: every
     * conversation of the business but his own.
     *
     * @return Builder<Conversation>
     */
    public function overseen(User $user): Builder
    {
        if ($this->overseesPlatform($user)) {
            return Conversation::withoutGlobalScope(BusinessScope::class)
                ->where('user_low_id', '!=', $user->id)
                ->where('user_high_id', '!=', $user->id);
        }

        $query = Conversation::query()
            ->where('business_id', $user->business_id)
            ->where('user_low_id', '!=', $user->id)
            ->where('user_high_id', '!=', $user->id);

        if ($user->role === UserRole::SUPER_ADMIN) {
            return $query;
        }

        $staff = array_map(fn (UserRole $role) => $role->value, self::STAFF_ROLES);
        $ownPeople = fn (Builder $query) => $query->whereNotIn('role', $staff);

        return $query
            ->whereHas('userLow', $ownPeople)
            ->whereHas('userHigh', $ownPeople);
    }

    public function canRead(User $user, Conversation $conversation): bool
    {
        if ($conversation->has($user)) {
            // One's own conversation, wherever one is working. An account
            // manager keeps it only while the business is his.
            return $user->role !== UserRole::ACCOUNT_MANAGER
                || $conversation->business_id === null
                || $this->manages($user, $conversation->business_id);
        }

        if ($this->overseesPlatform($user)) {
            return true;
        }

        return $conversation->business_id !== null
            && $conversation->business_id === $user->business_id
            && $this->oversees($user)
            && $this->overseen($user)->whereKey($conversation->id)->exists();
    }

    /**
     * The conversation between two people, if they have one.
     */
    public function between(User $one, User $other, ?int $businessId, bool $create = false): ?Conversation
    {
        $pair = [
            'business_id' => $businessId,
            'user_low_id' => min($one->id, $other->id),
            'user_high_id' => max($one->id, $other->id),
        ];

        // The pair says where it lives, so the reader's open business
        // must not narrow the search.
        $find = fn () => Conversation::withoutGlobalScope(BusinessScope::class)->where($pair)->first();

        if (! $create) {
            return $find();
        }

        if ($businessId !== null) {
            return Conversation::withoutGlobalScope(BusinessScope::class)->createOrFirst($pair);
        }

        // To a database two empty business ids are never equal, so its
        // "one per pair" rule does not hold here: take turns instead.
        return Cache::lock("conversation:{$pair['user_low_id']}:{$pair['user_high_id']}", 10)
            ->block(5, fn () => $find() ?? Conversation::create($pair));
    }

    /**
     * Whether this person may delete any message of the conversation,
     * not only his own: the account manager in the ones he takes part in,
     * and the super admin in his. Nobody else deletes what the super
     * admin wrote.
     */
    public function moderates(User $user, Conversation $conversation): bool
    {
        if (! $conversation->has($user)) {
            return false;
        }

        if ($user->role === UserRole::SUPER_ADMIN) {
            return true;
        }

        return $user->role === UserRole::ACCOUNT_MANAGER
            && ! User::whereKey($conversation->otherId($user))->where('role', UserRole::SUPER_ADMIN->value)->exists();
    }

    /**
     * Whether an order may travel in a conversation between these two:
     * orders are for the account manager and the confirmation agents,
     * never for fulfilment.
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
     * Messages waiting for this person: in the business he is working
     * in, or in the wide view everywhere.
     */
    public function unread(User $user, bool $wide = false): int
    {
        if (! $this->seesWide($user, $wide)) {
            return $user->business_id === null
                ? 0
                : $this->waiting($user)->where('conversations.business_id', $user->business_id)->count();
        }

        $waiting = $this->waiting($user);

        if ($user->role === UserRole::ACCOUNT_MANAGER) {
            $waiting->where(fn ($query) => $query
                ->whereNull('conversations.business_id')
                ->orWhereIn('conversations.business_id', $this->managedIds($user)));
        }

        return $waiting->count();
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
            ->whereNotNull('conversations.business_id')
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
     * The businesses an account manager looks after.
     *
     * @return array<int, int>
     */
    private function managedIds(User $user): array
    {
        return Business::where('account_manager_id', $user->id)->pluck('id')->all();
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
