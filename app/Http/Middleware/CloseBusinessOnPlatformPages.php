<?php

namespace App\Http\Middleware;

use App\Enums\UserRole;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The super admin is either on the platform panel or inside one business,
 * never both. While a business is open his business_id reads as it, and
 * BusinessScope would quietly narrow every platform query (counts,
 * dashboards, lists of all businesses) to that one business. So coming
 * back to a platform page closes the business he had open.
 */
class CloseBusinessOnPlatformPages
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user !== null && $user->role === UserRole::SUPER_ADMIN && $user->active_business_id !== null) {
            $user->forceFill(['active_business_id' => null])->save();
        }

        return $next($request);
    }
}
