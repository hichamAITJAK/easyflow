<?php

namespace App\Http\Controllers\Creatives;

use App\Enums\UserRole;
use App\Http\Controllers\Concerns\BuildsTableQuery;
use App\Http\Controllers\Controller;
use App\Models\CreativeCommission;
use App\Models\CreativeInvoice;
use App\Models\User;
use App\Services\Creatives\CreativePayService;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use InvalidArgumentException;

/**
 * Creatives editors' commissions and invoices: the same screen a business
 * has for its agents (CommissionEntryController), on the platform's own
 * tables. The super admin sees every editor and invoices and pays them;
 * an editor reads his own lines and invoices.
 *
 * The props keep the business page's shapes on purpose, so both screens
 * are drawn by the same CommissionsBoard.
 */
class CreativeCommissionController extends Controller
{
    use BuildsTableQuery;

    private const INVOICE_STATUSES = ['issued', 'paid', 'cancelled'];

    private const UNINVOICED = 'uninvoiced';

    public function __construct(private readonly CreativePayService $pay) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        $isAdmin = $this->isAdmin($user);

        $applyFilters = fn ($query) => $this->applyEntryFilters($query, $request, $isAdmin);

        $entries = $applyFilters(CreativeCommission::query())
            ->with(['editor:id,name,avatar', 'invoice:id,invoice_number,status'])
            ->tap(fn ($query) => $this->applySort($query, $request, ['amount', 'created_at'], default: 'created_at'))
            ->orderByDesc('creative_commissions.id')
            ->paginate($this->resolvePerPage($request))
            ->withQueryString()
            ->through(fn (CreativeCommission $line) => $this->entry($line));

        // Over every line, never the filters: the tiles hold still while
        // the list is narrowed.
        $totals = CreativeCommission::query()
            ->whereNotNull('creative_commissions.editor_id')
            ->when(! $isAdmin, fn ($q) => $q->where('creative_commissions.editor_id', $user->id))
            ->leftJoin('creative_invoices', 'creative_invoices.id', '=', 'creative_commissions.creative_invoice_id')
            ->selectRaw("creative_commissions.editor_id, count(*) as entries, sum(case when creative_commissions.creative_invoice_id is null then 1 else 0 end) as uninvoiced, max(creative_commissions.created_at) as last_entry_at, sum(creative_commissions.amount) as earned, sum(case when creative_invoices.status = 'paid' then creative_commissions.amount else 0 end) as paid")
            ->groupBy('creative_commissions.editor_id')
            ->toBase()
            ->get()
            ->keyBy('editor_id');

        $editors = $isAdmin
            ? User::where('role', UserRole::CREATIVES_EDITOR)->orderBy('name')->get(['id', 'name', 'avatar'])
            : collect([$user->only(['id', 'name', 'avatar'])]);

        $invoiceStatus = $request->string('invoice_status')->toString();
        $invoiceEditorId = $request->integer('invoice_agent');

        $invoices = CreativeInvoice::query()
            ->with('user:id,name,avatar')
            ->when(! $isAdmin, fn ($query) => $query->where('user_id', $user->id))
            ->when(in_array($invoiceStatus, self::INVOICE_STATUSES, true), fn ($query) => $query->where('status', $invoiceStatus))
            ->when($isAdmin && $invoiceEditorId > 0, fn ($query) => $query->where('user_id', $invoiceEditorId))
            ->latest('created_at')
            ->latest('id')
            ->paginate($this->resolvePerPage($request, perPageKey: 'invoices_per_page'), ['*'], 'invoices_page')
            ->withQueryString();

        $invoiceableCount = $applyFilters(CreativeCommission::query())
            ->whereNull('creative_commissions.creative_invoice_id')
            ->count();

        $invoiceableEditorCount = $isAdmin && $invoiceableCount > 0
            ? $applyFilters(CreativeCommission::query())
                ->whereNull('creative_commissions.creative_invoice_id')
                ->distinct()
                ->count('creative_commissions.editor_id')
            : 0;

        return Inertia::render($isAdmin ? 'super-admin/creative-commissions/index' : 'creatives/commissions', [
            'entries' => $entries,
            'invoiceableCount' => $invoiceableCount,
            'invoiceableAgentCount' => $invoiceableEditorCount,
            'totalsByAgent' => $totals->map(fn ($row) => [
                'entries' => (int) $row->entries,
                'uninvoiced' => (int) $row->uninvoiced,
                'last_entry_at' => $row->last_entry_at,
                'earned' => (float) $row->earned,
                'paid' => (float) $row->paid,
                'pending' => (float) $row->earned - (float) $row->paid,
            ]),
            'agents' => $editors,
            'invoices' => $invoices,
            'isAdmin' => $isAdmin,
            'filters' => $request->only(['per_page', 'agent_id', 'date_from', 'date_to', 'status', 'invoice_status', 'invoice_agent', 'invoices_per_page', 'sort', 'direction']),
        ]);
    }

    /** Invoice the ticked lines: one invoice per editor among them. */
    public function generateInvoice(Request $request): RedirectResponse
    {
        abort_unless($this->isAdmin($request->user()), 403);

        $data = $request->validate([
            'entry_ids' => ['required', 'array', 'min:1'],
            'entry_ids.*' => [Rule::exists(CreativeCommission::class, 'id')->whereNull('creative_invoice_id')],
        ]);

        try {
            $invoices = $this->pay->generateInvoices($data['entry_ids']);
        } catch (InvalidArgumentException $e) {
            abort(422, $e->getMessage());
        }

        Inertia::flash('toast', [
            'type' => 'success',
            'message' => $invoices->count() > 1
                ? __(':count invoices generated.', ['count' => $invoices->count()])
                : __('Invoice generated.'),
        ]);

        return back(fallback: route('super-admin.creative-commissions.index'));
    }

    /** Invoice every uninvoiced line the current filters select. */
    public function generateInvoicesFromFilters(Request $request): RedirectResponse
    {
        abort_unless($this->isAdmin($request->user()), 403);

        $ids = $this->applyEntryFilters(CreativeCommission::query(), $request, isAdmin: true)
            ->whereNull('creative_commissions.creative_invoice_id')
            ->pluck('creative_commissions.id')
            ->all();

        if ($ids === []) {
            Inertia::flash('toast', ['type' => 'error', 'message' => __('No uninvoiced entries match these filters.')]);

            return to_route('super-admin.creative-commissions.index', $request->query());
        }

        try {
            $invoices = $this->pay->generateInvoices($ids);
        } catch (InvalidArgumentException $e) {
            abort(422, $e->getMessage());
        }

        Inertia::flash('toast', [
            'type' => 'success',
            'message' => $invoices->count() > 1
                ? __(':invoices invoices generated from :entries entries.', ['invoices' => $invoices->count(), 'entries' => count($ids)])
                : __('Invoice generated from :count entries.', ['count' => count($ids)]),
        ]);

        return to_route('super-admin.creative-commissions.index', $request->query());
    }

    public function markInvoicePaid(Request $request, CreativeInvoice $invoice): RedirectResponse
    {
        abort_unless($this->isAdmin($request->user()), 403);

        $this->pay->markInvoicePaid($invoice);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Invoice marked as paid.')]);

        return back(fallback: route('super-admin.creative-commissions.index'));
    }

    /** One invoice with its lines, for the preview sheet. */
    public function showInvoice(Request $request, CreativeInvoice $invoice): JsonResponse
    {
        $this->authorizeInvoiceRead($request, $invoice);
        $invoice->load(['user:id,name,email', 'commissions' => fn ($query) => $query->orderBy('id')]);
        $editor = $invoice->user;

        return response()->json([
            'invoice_number' => $invoice->invoice_number,
            'status' => $invoice->status,
            'period_start' => $invoice->period_start->toDateString(),
            'period_end' => $invoice->period_end->toDateString(),
            'issued_at' => $invoice->created_at->toDateString(),
            'total_amount' => $invoice->total_amount,
            'notes' => $invoice->notes,
            'business_name' => null,
            'agent' => $editor ? ['name' => $editor->name, 'email' => $editor->email] : null,
            'entries' => $invoice->commissions->map(fn (CreativeCommission $line) => [
                'id' => $line->id,
                'reference' => null,
                'description' => $line->description,
                'created_at' => $line->created_at->toDateString(),
                'entry_type' => 'creative',
                'amount' => $line->amount,
            ])->values(),
        ]);
    }

    /** The same PDF a business's agents get, issued by the platform. */
    public function downloadInvoice(Request $request, CreativeInvoice $invoice): HttpResponse
    {
        $this->authorizeInvoiceRead($request, $invoice);

        return Pdf::loadView('pdf.invoice', ['invoice' => $this->invoiceView($invoice)])
            ->download("{$invoice->invoice_number}.pdf");
    }

    /**
     * The invoice in the shape the PDF view reads (a business invoice's):
     * no business, so the platform's name heads it; its lines as entries.
     */
    private function invoiceView(CreativeInvoice $invoice): object
    {
        $invoice->load(['user:id,name,email', 'commissions' => fn ($query) => $query->orderBy('id')]);

        return (object) [
            'invoice_number' => $invoice->invoice_number,
            'business' => null,
            'user' => $invoice->user,
            'period_start' => $invoice->period_start,
            'period_end' => $invoice->period_end,
            'status' => $invoice->status,
            'total_amount' => $invoice->total_amount,
            'notes' => $invoice->notes,
            'ledgerEntries' => $invoice->commissions->map(fn (CreativeCommission $line) => (object) [
                'id' => $line->id,
                'order' => null,
                'order_id' => null,
                'description' => $line->description,
                'created_at' => $line->created_at,
                'entry_type' => 'creative',
                'amount' => $line->amount,
            ]),
        ];
    }

    /**
     * @param  Builder<CreativeCommission>  $query
     * @return Builder<CreativeCommission>
     */
    private function applyEntryFilters(Builder $query, Request $request, bool $isAdmin): Builder
    {
        $user = $request->user();
        $editorId = $request->integer('agent_id');
        $status = $request->string('status')->toString();

        return $query
            ->whereNotNull('creative_commissions.editor_id')
            ->when(! $isAdmin, fn ($q) => $q->where('creative_commissions.editor_id', $user->id))
            ->when($isAdmin && $editorId, fn ($q) => $q->where('creative_commissions.editor_id', $editorId))
            ->when($request->date('date_from'), fn ($q, $date) => $q->whereDate('creative_commissions.created_at', '>=', $date))
            ->when($request->date('date_to'), fn ($q, $date) => $q->whereDate('creative_commissions.created_at', '<=', $date))
            ->when(
                $status === self::UNINVOICED,
                fn ($q) => $q->whereNull('creative_commissions.creative_invoice_id'),
                fn ($q) => $q->when(
                    in_array($status, self::INVOICE_STATUSES, true),
                    fn ($q) => $q->whereHas('invoice', fn ($invoice) => $invoice->where('status', $status)),
                ),
            );
    }

    /**
     * A line in the shape of a business's commission entry.
     *
     * @return array<string, mixed>
     */
    private function entry(CreativeCommission $line): array
    {
        return [
            'id' => $line->id,
            'user_id' => $line->editor_id,
            'user' => $line->editor?->only(['id', 'name', 'avatar']),
            'order_id' => null,
            'order' => null,
            'description' => $line->description,
            'commission_rule_id' => null,
            'invoice_id' => $line->creative_invoice_id,
            'invoice' => $line->invoice?->only(['id', 'invoice_number', 'status']),
            'amount' => (string) $line->amount,
            'entry_type' => 'creative',
            'reversed_entry_id' => null,
            'created_at' => $line->created_at->toIso8601String(),
        ];
    }

    private function authorizeInvoiceRead(Request $request, CreativeInvoice $invoice): void
    {
        $user = $request->user();

        abort_unless($this->isAdmin($user) || $invoice->user_id === $user->id, 403);
    }

    private function isAdmin(User $user): bool
    {
        return $user->role === UserRole::SUPER_ADMIN;
    }
}
