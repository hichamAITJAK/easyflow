<?php

namespace App\Services\Creatives;

use App\Models\CreativeCommission;
use App\Models\CreativeInvoice;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * How the platform pays its creatives editors: the same invoice flow a
 * business runs for its agents (CommissionService), on the platform's own
 * tables. A line is paid when its invoice is.
 */
class CreativePayService
{
    /**
     * Bundle the given uninvoiced lines into one invoice per editor they
     * belong to, issued and waiting to be paid.
     *
     * @param  array<int, int>  $commissionIds
     * @return Collection<int, CreativeInvoice>
     */
    public function generateInvoices(array $commissionIds): Collection
    {
        $byEditor = CreativeCommission::whereIn('id', $commissionIds)
            ->whereNull('creative_invoice_id')
            ->whereNotNull('editor_id')
            ->get()
            ->groupBy('editor_id');

        if ($byEditor->isEmpty()) {
            throw new InvalidArgumentException('None of the selected lines can be invoiced.');
        }

        return DB::transaction(fn () => $byEditor
            ->map(fn (Collection $lines, int $editorId) => $this->invoice($editorId, $lines))
            ->values());
    }

    /**
     * The invoice is paid: so is every line on it.
     */
    public function markInvoicePaid(CreativeInvoice $invoice): CreativeInvoice
    {
        DB::transaction(function () use ($invoice) {
            $invoice->update(['status' => 'paid']);
            $invoice->commissions()->whereNull('paid_at')->update(['paid_at' => now()]);
        });

        return $invoice;
    }

    /**
     * Pay one line straight from the Creatives page: wraps it in its own
     * invoice when it has none, then marks that invoice paid.
     */
    public function payLine(CreativeCommission $line): CreativeInvoice
    {
        $invoice = $line->invoice ?? $this->generateInvoices([$line->id])->first();

        return $this->markInvoicePaid($invoice);
    }

    /**
     * @param  Collection<int, CreativeCommission>  $lines
     */
    private function invoice(int $editorId, Collection $lines): CreativeInvoice
    {
        $invoice = CreativeInvoice::create([
            'user_id' => $editorId,
            'invoice_number' => 'CRV-'.now()->format('Ymd').'-'.Str::upper(Str::random(6)),
            'period_start' => $lines->min('created_at'),
            'period_end' => $lines->max('created_at'),
            'total_amount' => $lines->sum('amount'),
            'status' => 'issued',
        ]);

        CreativeCommission::whereIn('id', $lines->pluck('id'))->update(['creative_invoice_id' => $invoice->id]);

        return $invoice;
    }
}
