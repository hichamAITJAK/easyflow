<?php

namespace App\Http\Controllers\Finance;

use App\Http\Controllers\Concerns\ResolvesReportPeriod;
use App\Http\Controllers\Controller;
use App\Services\Operations\Finance\CashTracking;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Finance › Cash tracking: one row per courier account of the business
 * (see CashTracking).
 */
class CashTrackingController extends Controller
{
    use ResolvesReportPeriod;

    public function index(Request $request, CashTracking $cash): Response
    {
        $period = $request->string('period')->toString() ?: '30d';
        [$since, $until] = $this->resolveReportPeriod($period, $request);

        return Inertia::render('finance/cash', [
            'filters' => [
                'period' => $period !== '30d' ? $period : null,
                'date_from' => $period === 'custom' ? $since->toDateString() : null,
                'date_to' => $period === 'custom' ? $until->toDateString() : null,
            ],
            'couriers' => $cash->rows($request->user()->business_id, $since, $until),
        ]);
    }
}
