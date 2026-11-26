<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Concerns\FiltersOrdersByBucket;
use App\Http\Controllers\Concerns\ScopesAgentAccess;
use App\Http\Controllers\Controller;
use App\Models\CommissionLedgerEntry;
use App\Models\Order;
use App\Models\User;
use App\Services\Operations\Dashboard\DashboardMetrics;
use App\Services\Operations\Performance\AgentPerformanceEvaluator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * The mobile Confirmation agent navigator's Dashboard tab (PRD UC-23).
 *
 * Answers one question the agent opens the app for: how am I doing? Their
 * all-time totals, what work is still waiting, and what they've earned —
 * nothing about other agents, stores, or products, which are the admin
 * dashboard's questions rather than an agent's.
 *
 * Totals come from DashboardMetrics — the same live calculation the web
 * dashboards use, so the app and the website never disagree. The queue
 * counts reuse the bucket counts the Leads screen itself shows.
 */
class DashboardController extends Controller
{
    use FiltersOrdersByBucket;
    use ScopesAgentAccess;

    public function __construct(
        private readonly AgentPerformanceEvaluator $performance,
        private readonly DashboardMetrics $metrics,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        // All time: the agent's every order, counted the same way as the
        // web dashboards.
        $rows = $this->metrics->daily($user->business_id, Carbon::create(2000), Carbon::today(), ['agent_id' => $user->id]);

        $handled = (int) $rows->sum('orders_count');
        $confirmed = (int) $rows->sum('confirmed_count');

        return response()->json([
            'totals' => [
                'handled' => $handled,
                'confirmed' => $confirmed,
                'confirmation_rate' => $this->rate($confirmed, $handled),
                'earnings' => $this->earningsFor($user->business_id, $user->id),
            ],
            'queue' => $this->queueCounts($request),
            'target' => $this->performance->progressFor($user),
            'warning' => $this->warningFor($user),
        ]);
    }

    /**
     * UC-22's performance warning, shown in-app rather than only as a
     * notification the agent may have dismissed days ago.
     *
     * Shares AgentPerformanceEvaluator with the nightly warning command,
     * so the banner and the notification can never disagree about whether
     * this agent is below target. Null when they're meeting every target
     * that applies, or haven't handled enough orders to be judged.
     *
     * @return array<string, mixed>|null
     */
    private function warningFor(User $user): ?array
    {
        $shortfall = $this->performance->worstShortfallFor($user);

        if ($shortfall === null) {
            return null;
        }

        return [
            'metric' => $shortfall['metric']->value,
            'actual_rate' => $shortfall['actual_rate'],
            'target_rate' => $shortfall['target_rate'],
        ];
    }

    /**
     * Bucket counts for the "what's left" links, straight from the same
     * helper the Leads screen's own counts endpoint uses.
     *
     * @return array<string, int>
     */
    private function queueCounts(Request $request): array
    {
        $query = $this->applyOrderAssignmentScope(Order::query(), $request->user())
            ->where('business_id', $request->user()->business_id);

        return $this->orderBucketCounts($query);
    }

    /**
     * What the agent has earned in total. Read from the commission ledger
     * rather than daily_stats_summary's commission_total: the ledger is
     * the record an agent is actually paid against, and the Commission tab
     * shows the same source — two numbers that disagree on the same screen
     * would be worse than one that lags.
     */
    private function earningsFor(int $businessId, int $userId): float
    {
        return (float) CommissionLedgerEntry::query()
            ->where('business_id', $businessId)
            ->where('user_id', $userId)
            ->sum('amount');
    }

    /**
     * Null rather than zero when nothing was handled — no orders means no
     * rate to report, which is a different fact from a rate of 0%.
     */
    private function rate(int $confirmed, int $handled): ?float
    {
        return $handled > 0 ? round(($confirmed / $handled) * 100, 1) : null;
    }
}
