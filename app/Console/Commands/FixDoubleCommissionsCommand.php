<?php

namespace App\Console\Commands;

use App\Enums\CommissionAmountType;
use App\Models\CommissionLedgerEntry;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class FixDoubleCommissionsCommand extends Command
{
    /**
     * @var string
     */
    protected $signature = 'commissions:fix-double-payments
        {--business= : Only this business ID}
        {--fix : Remove the extra payments (without it, only a preview is shown)}';

    /**
     * @var string
     */
    protected $description = 'Find orders where a fixed "per order" commission was paid once per product line, and remove the extra payments';

    /**
     * A fixed commission used to be paid once per product line, so an
     * order with two products paid its agent twice. The listeners now pay
     * it once (see PaysOrderCommission); this corrects what was written
     * before.
     *
     * Only the order commission itself is looked at: earned entries with
     * an order, a fixed-amount rule and no description (upsell, fulfilment
     * and bonus entries all carry one or have no rule). The oldest entry
     * of each order is kept. An extra entry already on an invoice is
     * reported and left alone: that money was agreed, or paid, and is the
     * business's call.
     */
    public function handle(): int
    {
        $groups = DB::table('commission_ledger_entries as entries')
            ->join('commission_rules as rules', 'rules.id', '=', 'entries.commission_rule_id')
            ->where('entries.entry_type', 'earned')
            ->whereNotNull('entries.order_id')
            ->whereNull('entries.description')
            ->whereNull('entries.performance_target_id')
            ->whereNull('entries.content_request_id')
            ->where('rules.amount_type', CommissionAmountType::FIXED->value)
            ->when($this->option('business'), fn ($query, $id) => $query->where('entries.business_id', $id))
            ->groupBy('entries.order_id', 'entries.user_id', 'entries.commission_rule_id')
            ->havingRaw('count(*) > 1')
            ->selectRaw('entries.order_id, entries.user_id, entries.commission_rule_id, count(*) as paid, min(entries.id) as keep_id')
            ->orderBy('entries.order_id')
            ->get();

        if ($groups->isEmpty()) {
            $this->info('No double payments found.');

            return self::SUCCESS;
        }

        $references = DB::table('orders')->whereIn('id', $groups->pluck('order_id'))->pluck('reference', 'id');
        $names = DB::table('users')->whereIn('id', $groups->pluck('user_id'))->pluck('name', 'id');

        $fix = (bool) $this->option('fix');
        $removed = 0;
        $removedMad = 0.0;
        $invoiced = 0;

        foreach ($groups as $group) {
            $extras = CommissionLedgerEntry::withoutGlobalScopes()
                ->where('order_id', $group->order_id)
                ->where('user_id', $group->user_id)
                ->where('commission_rule_id', $group->commission_rule_id)
                ->where('entry_type', 'earned')
                ->whereNull('description')
                ->where('id', '!=', $group->keep_id)
                ->get();

            $free = $extras->whereNull('invoice_id');
            $onInvoice = $extras->whereNotNull('invoice_id');

            $this->line(sprintf(
                '%s  %s  paid %d times  →  %d extra (%.2f MAD)%s',
                $references[$group->order_id] ?? "order #{$group->order_id}",
                $names[$group->user_id] ?? "user #{$group->user_id}",
                $group->paid,
                $free->count(),
                (float) $free->sum('amount'),
                $onInvoice->isEmpty() ? '' : sprintf(', %d already invoiced: left as is', $onInvoice->count()),
            ));

            $removed += $free->count();
            $removedMad += (float) $free->sum('amount');
            $invoiced += $onInvoice->count();

            if ($fix && $free->isNotEmpty()) {
                CommissionLedgerEntry::withoutGlobalScopes()->whereIn('id', $free->pluck('id'))->delete();
            }
        }

        $this->info(sprintf(
            '%d extra payments (%.2f MAD) %s on %d orders.%s',
            $removed,
            $removedMad,
            $fix ? 'removed' : 'would be removed',
            $groups->count(),
            $invoiced > 0 ? " {$invoiced} already invoiced were left as they are." : '',
        ));

        if (! $fix) {
            $this->comment('Nothing was changed. Run again with --fix to remove them.');
        }

        return self::SUCCESS;
    }
}
