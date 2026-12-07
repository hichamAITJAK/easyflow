<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Http\Controllers\Concerns\ResolvesReportPeriod;
use App\Http\Controllers\Controller;
use App\Models\Business;
use App\Services\Operations\Finance\CashTracking;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The platform's cash tracking: every business's courier accounts, each
 * row naming its business, with the same figures as the tenant page.
 * A business filter narrows it to one.
 */
class CashTrackingController extends Controller
{
    use ResolvesReportPeriod;

    public function index(Request $request, CashTracking $cash): Response
    {
        $period = $request->string('period')->toString() ?: '30d';
        [$since, $until] = $this->resolveReportPeriod($period, $request);

        $businesses = Business::orderBy('name')->get(['id', 'name', 'logo']);
        $businessId = $request->integer('business') ?: null;

        if ($businessId !== null && ! $businesses->contains('id', $businessId)) {
            $businessId = null;
        }

        return Inertia::render('super-admin/cash-tracking/index', [
            'filters' => [
                'period' => $period !== '30d' ? $period : null,
                'date_from' => $period === 'custom' ? $since->toDateString() : null,
                'date_to' => $period === 'custom' ? $until->toDateString() : null,
                'business' => $businessId !== null ? (string) $businessId : null,
            ],
            'businesses' => $businesses->map(fn (Business $business) => [
                'id' => $business->id,
                'name' => $business->name,
                'logo' => $business->logo,
            ])->values(),
            'couriers' => $cash->rows($businessId, $since, $until),
        ]);
    }
}
