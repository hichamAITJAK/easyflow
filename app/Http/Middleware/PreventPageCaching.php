<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Tells the browser, and any cache in front of the app, never to keep a
 * page.
 *
 * Every Inertia page lives at one URL in two forms: the HTML document and
 * the JSON the app loads while navigating. A browser waking a sleeping tab
 * can restore the saved JSON instead of the HTML and show raw data to the
 * user. With nothing saved, a restored tab always asks the server again.
 * Pages also carry the signed-in user's data, which should not sit in a
 * cache either.
 *
 * File downloads are left alone: they are not pages, and some browsers
 * refuse to save a download marked no-store.
 */
class PreventPageCaching
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        if ($response instanceof BinaryFileResponse || $response instanceof StreamedResponse) {
            return $response;
        }

        $response->headers->set('Cache-Control', 'no-store, private');

        return $response;
    }
}
