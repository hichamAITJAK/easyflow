<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Services\Operations\Messages\TeamChat;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Laravel\Fortify\Contracts\PasskeyUser;
use Laravel\Fortify\PasskeyAuthenticatable;
use Laravel\Fortify\TwoFactorAuthenticatable;
use Laravel\Sanctum\HasApiTokens;

/**
 * @property int $id
 * @property int|null $business_id
 * @property string $name
 * @property string $email
 * @property string|null $google_id
 * @property string|null $phone
 * @property string|null $password
 * @property UserRole $role
 * @property UserStatus $status
 * @property string|null $avatar
 * @property Carbon|null $last_login_at
 * @property Carbon|null $email_verified_at
 * @property string|null $two_factor_secret
 * @property string|null $two_factor_recovery_codes
 * @property Carbon|null $two_factor_confirmed_at
 * @property string|null $remember_token
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['business_id', 'active_business_id', 'name', 'email', 'google_id', 'phone', 'password', 'role', 'status', 'locale', 'avatar', 'last_login_at'])]
#[Hidden(['password', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token'])]
class User extends Authenticatable implements PasskeyUser
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, PasskeyAuthenticatable, TwoFactorAuthenticatable;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'two_factor_confirmed_at' => 'datetime',
            'last_login_at' => 'datetime',
            'role' => UserRole::class,
            'status' => UserStatus::class,
        ];
    }

    /**
     * Get the business that owns this user.
     *
     * @return BelongsTo<Business, $this>
     */
    /**
     * A super admin never belongs to a business. Enforced at save time
     * rather than trusted to every caller: the users table cascade-deletes
     * with its business, so a super admin that carries a business_id is
     * destroyed the moment that business is removed — which is exactly
     * the account that must survive it.
     */
    protected static function booted(): void
    {
        static::saving(function (User $user): void {
            // Platform people (super admin, account manager, creatives
            // editor) belong to no business. Staff work in the one they
            // have open, active_business_id (see businessId()); nobody else
            // opens one.
            if ($user->role->isPlatform()) {
                $user->attributes['business_id'] = null;
            }

            if (! $user->role->isStaff()) {
                $user->attributes['active_business_id'] = null;
            }
        });

        // A deleted person's conversations go with them, photos included.
        static::deleting(function (User $user): void {
            app(TeamChat::class)->forget($user);
        });
    }

    public function business(): BelongsTo
    {
        return $this->belongsTo(Business::class);
    }

    /**
     * The business this user works in.
     *
     * For everyone it is the business they belong to. Platform staff (an
     * account manager, the super admin) belong to none: their users row
     * keeps business_id empty, so they are on no business's team, counts
     * or lists and are not deleted with one. What they read here is the
     * business they currently have open, which is what lets every tenant
     * screen, scope and check treat them as that business's admin without
     * knowing they exist.
     *
     * @return Attribute<int|null, never>
     */
    protected function businessId(): Attribute
    {
        return Attribute::make(
            get: fn (mixed $value, array $attributes) => in_array($attributes['role'] ?? null, [UserRole::ACCOUNT_MANAGER->value, UserRole::FULFILMENT_MANAGER->value, UserRole::SUPER_ADMIN->value], true)
                ? (isset($attributes['active_business_id']) ? (int) $attributes['active_business_id'] : null)
                : ($value === null ? null : (int) $value),
        );
    }

    /**
     * The businesses an account manager looks after.
     *
     * @return HasMany<Business, $this>
     */
    public function managedBusinesses(): HasMany
    {
        return $this->hasMany(Business::class, 'account_manager_id');
    }

    /**
     * The businesses a fulfilment manager runs the warehouse of.
     *
     * @return HasMany<Business, $this>
     */
    public function fulfilmentBusinesses(): HasMany
    {
        return $this->hasMany(Business::class, 'fulfilment_manager_id');
    }

    /**
     * The businesses this person holds in his role (see
     * UserRole::portfolioColumns): an account manager's or a fulfilment
     * manager's. Not for eager loading, which has no role to read.
     *
     * @return HasMany<Business, $this>
     */
    public function portfolio(): HasMany
    {
        return $this->role === UserRole::FULFILMENT_MANAGER
            ? $this->fulfilmentBusinesses()
            : $this->managedBusinesses();
    }

    /**
     * The Creatives products a creatives editor works on.
     *
     * @return BelongsToMany<CreativeProduct, $this>
     */
    public function creativeProducts(): BelongsToMany
    {
        return $this->belongsToMany(CreativeProduct::class, 'creative_product_editor');
    }

    /**
     * How the platform pays an account manager.
     *
     * @return HasOne<AccountManagerProfile, $this>
     */
    public function accountManagerProfile(): HasOne
    {
        return $this->hasOne(AccountManagerProfile::class);
    }

    /**
     * Get the orders assigned to this user as a delivery agent.
     *
     * @return HasMany<Order, $this>
     */
    public function assignedOrders(): HasMany
    {
        return $this->hasMany(Order::class, 'assigned_agent_id');
    }

    /**
     * Get the agent scopes restricting this user's visibility.
     *
     * @return HasMany<AgentScope, $this>
     */
    public function agentScopes(): HasMany
    {
        return $this->hasMany(AgentScope::class);
    }

    /**
     * Get this user's registered push notification device tokens — one per
     * device (PRD: "supports multiple devices per user"), so a notification
     * fans out to every device they're logged in on.
     *
     * @return HasMany<DeviceToken, $this>
     */
    public function deviceTokens(): HasMany
    {
        return $this->hasMany(DeviceToken::class);
    }

    /**
     * Get the commission rules assigned to this user.
     *
     * @return HasMany<CommissionRule, $this>
     */
    public function commissionRules(): HasMany
    {
        return $this->hasMany(CommissionRule::class);
    }

    /**
     * Get the performance targets assigned to this user.
     *
     * @return HasMany<PerformanceTarget, $this>
     */
    public function performanceTargets(): HasMany
    {
        return $this->hasMany(PerformanceTarget::class);
    }

    /**
     * Get the commission ledger entries earned by this user.
     *
     * @return HasMany<CommissionLedgerEntry, $this>
     */
    public function commissionLedgerEntries(): HasMany
    {
        return $this->hasMany(CommissionLedgerEntry::class);
    }

    /**
     * Get the order status events changed by this user.
     *
     * @return HasMany<OrderStatusEvent, $this>
     */
    public function orderStatusEventsChanged(): HasMany
    {
        return $this->hasMany(OrderStatusEvent::class, 'changed_by_user_id');
    }

    /**
     * Resolve the avatar's public URL from its stored path: uploaded files
     * live on the public storage disk, preset avatars under public/assets.
     *
     * Deliberately host-relative (not Storage::disk('public')->url(), which
     * bakes in APP_URL) — APP_URL rarely matches the port/host actually
     * serving the app in local dev, which silently 404s the image while
     * looking like a rendering bug.
     *
     * @return Attribute<string, string|null>
     */
    protected function avatar(): Attribute
    {
        return Attribute::make(
            get: fn (?string $value) => match (true) {
                $value === null => null,
                str_starts_with($value, 'assets/') => '/'.$value,
                default => '/storage/'.$value,
            },
        );
    }
}
