<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Creatives leave the businesses: the super admin runs the module from the
 * platform, creatives editors belong to no business, and the platform pays
 * them from its own ledger (creative_commissions), never from a business's
 * commissions, invoices or finance pages.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('creative_commissions', function (Blueprint $table) {
            $table->id();
            // Kept after the editor's account is deleted so the pay history
            // still adds up.
            $table->foreignId('editor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('content_request_id')->nullable()->constrained('content_requests')->nullOnDelete();
            $table->decimal('amount', 10, 2);
            $table->string('description')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->timestamps();

            $table->index(['editor_id', 'paid_at']);
        });

        // Move the editors' pay rows out of the business ledger. A row was
        // paid when its invoice was.
        $entries = DB::table('commission_ledger_entries as entries')
            ->leftJoin('invoices', 'invoices.id', '=', 'entries.invoice_id')
            ->where('entries.entry_type', 'creative')
            ->get(['entries.id', 'entries.user_id', 'entries.content_request_id', 'entries.amount', 'entries.description', 'entries.invoice_id', 'entries.created_at', 'invoices.status as invoice_status', 'invoices.updated_at as invoice_updated_at']);

        foreach ($entries as $entry) {
            DB::table('creative_commissions')->insert([
                'editor_id' => $entry->user_id,
                'content_request_id' => $entry->content_request_id,
                'amount' => $entry->amount,
                'description' => $entry->description,
                'paid_at' => $entry->invoice_status === 'paid' ? $entry->invoice_updated_at : null,
                'created_at' => $entry->created_at,
                'updated_at' => $entry->created_at,
            ]);
        }

        $invoiceIds = $entries->pluck('invoice_id')->filter()->unique()->values();

        DB::table('commission_ledger_entries')->where('entry_type', 'creative')->delete();

        // Invoices that only ever held editor pay are empty now.
        if ($invoiceIds->isNotEmpty()) {
            DB::table('invoices')
                ->whereIn('id', $invoiceIds)
                ->whereNotExists(fn ($query) => $query->select(DB::raw(1))
                    ->from('commission_ledger_entries')
                    ->whereColumn('commission_ledger_entries.invoice_id', 'invoices.id'))
                ->delete();
        }

        Schema::table('commission_ledger_entries', function (Blueprint $table) {
            $table->dropConstrainedForeignId('content_request_id');
        });

        Schema::table('creative_product_editor', function (Blueprint $table) {
            $table->dropConstrainedForeignId('business_id');
        });

        Schema::table('content_requests', function (Blueprint $table) {
            $table->dropForeign(['business_id']);
            $table->dropIndex(['business_id', 'status']);
            $table->dropColumn('business_id');
        });

        Schema::table('creative_products', function (Blueprint $table) {
            $table->dropForeign(['business_id']);
            $table->dropIndex(['business_id', 'status']);
            $table->dropColumn('business_id');
            $table->index('status');
        });

        // Editors belong to no business any more.
        DB::table('users')->where('role', 'creatives_editor')->update(['business_id' => null]);
    }

    /**
     * Gives the columns back, empty: which business a product or an editor
     * belonged to is not recorded any more, and editor pay stays in
     * creative_commissions.
     */
    public function down(): void
    {
        Schema::table('creative_products', function (Blueprint $table) {
            $table->dropIndex(['status']);
            $table->foreignId('business_id')->nullable()->after('id')->constrained('businesses')->cascadeOnDelete();
        });

        Schema::table('content_requests', function (Blueprint $table) {
            $table->foreignId('business_id')->nullable()->after('id')->constrained('businesses')->cascadeOnDelete();
        });

        Schema::table('creative_product_editor', function (Blueprint $table) {
            $table->foreignId('business_id')->nullable()->after('id')->constrained('businesses')->cascadeOnDelete();
        });

        Schema::table('commission_ledger_entries', function (Blueprint $table) {
            $table->foreignId('content_request_id')->nullable()->after('performance_target_id')
                ->constrained('content_requests')->nullOnDelete();
        });

        Schema::dropIfExists('creative_commissions');
    }
};
