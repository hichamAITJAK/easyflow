<?php

namespace App\Http\Middleware;

use App\Enums\UserRole;
use App\Services\Operations\AccountManagers\AccountManagerService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * An account manager works in a business only while it is his.
 *
 * The business he has open is a stored id. If the super admin takes that
 * business away while he is signed in, nothing else would stop his next
 * request from still reading it as its admin, so the id is checked on
 * every request and cleared the moment it stops being his. With no
 * business open, the tenant gate refuses him and he lands on his own
 * home page.
 */
class KeepAccountManagerInHisBusinesses
{
    public function __construct(private readonly AccountManagerService $accountManagers) {}

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (
            $user !== null
            && $user->role === UserRole::ACCOUNT_MANAGER
            && $user->active_business_id !== null
            && ! $this->accountManagers->holdsActiveBusiness($user)
        ) {
            $user->forceFill(['active_business_id' => null])->save();
        }

        return $next($request);
    }
}
