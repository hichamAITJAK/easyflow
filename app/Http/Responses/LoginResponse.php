<?php

namespace App\Http\Responses;

use App\Enums\UserRole;
use App\Models\User;
use App\Services\PostHogService;
use Illuminate\Contracts\Auth\StatefulGuard;
use Illuminate\Http\JsonResponse;
use Laravel\Fortify\Contracts\LoginResponse as LoginResponseContract;
use Laravel\Fortify\Fortify;

class LoginResponse implements LoginResponseContract
{
    public function __construct(
        protected StatefulGuard $guard,
        protected PostHogService $posthog,
    ) {}

    /**
     * Redirect a super admin into the platform panel instead of the tenant
     * dashboard; every other role keeps Fortify's normal intended-url flow.
     */
    public function toResponse($request)
    {
        if ($request->wantsJson()) {
            return new JsonResponse(['two_factor' => false]);
        }

        /** @var User $user */
        $user = $this->guard->user();

        // PostHog: Identify and track login
        $this->posthog->identify((string) $user->id, [
            'email' => $user->email,
            'name' => $user->name,
            'role' => $user->role->value,
            'business_id' => $user->business_id,
        ]);
        $this->posthog->capture((string) $user->id, 'user_logged_in', [
            'role' => $user->role->value,
            'login_method' => 'password',
        ]);

        if ($user->role === UserRole::SUPER_ADMIN) {
            return redirect()->intended(route('super-admin.businesses.index'));
        }

        // An account manager starts from his own businesses, never from a
        // stored tenant URL: he may have no business open yet.
        if ($user->role === UserRole::ACCOUNT_MANAGER) {
            return redirect()->route('manager.home');
        }

        if ($user->role === UserRole::FULFILMENT_MANAGER) {
            return redirect()->route('fulfilment-manager.dashboard');
        }

        // A fulfilment agent's whole job is the scan workspace, and the
        // tenant dashboard shows them nothing they can act on. Sent
        // without ->intended() on purpose: the stored intended URL is
        // usually a page this role can't open, which would bounce them
        // into a 403 immediately after a successful login.
        if ($user->role === UserRole::FULFILMENT_AGENT) {
            return redirect()->route('fulfillment.index');
        }

        if ($user->role === UserRole::CREATIVES_EDITOR) {
            return redirect()->route('creatives.index');
        }

        return redirect()->intended(Fortify::redirects('login'));
    }
}
