<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Invoices for creatives editors, issued by the platform: the same
 * invoice flow a business uses for its agents (generate, preview, PDF,
 * mark paid), kept apart from every business's own invoices.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('creative_invoices', function (Blueprint $table) {
            $table->id();
            // The editor. Kept after his account is deleted so the paper
            // trail still adds up.
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('invoice_number')->unique();
            $table->date('period_start');
            $table->date('period_end');
            $table->decimal('total_amount', 10, 2)->default(0);
            $table->string('status', 20)->default('issued'); // issued, paid, cancelled
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status']);
        });

        Schema::table('creative_commissions', function (Blueprint $table) {
            $table->foreignId('creative_invoice_id')->nullable()->after('content_request_id')
                ->constrained('creative_invoices')->nullOnDelete();
        });

        // Lines already paid get the paper they never had: one paid invoice
        // per editor and payment day.
        $paid = DB::table('creative_commissions')->whereNotNull('paid_at')->orderBy('id')->get();

        foreach ($paid->groupBy(fn ($row) => $row->editor_id.'|'.substr((string) $row->paid_at, 0, 10)) as $rows) {
            $first = $rows->first();
            $invoiceId = DB::table('creative_invoices')->insertGetId([
                'user_id' => $first->editor_id,
                'invoice_number' => 'CRV-'.substr(str_replace('-', '', (string) $first->paid_at), 0, 8).'-'.Str::upper(Str::random(6)),
                'period_start' => substr((string) $rows->min('created_at'), 0, 10),
                'period_end' => substr((string) $rows->max('created_at'), 0, 10),
                'total_amount' => $rows->sum('amount'),
                'status' => 'paid',
                'created_at' => $first->paid_at,
                'updated_at' => $first->paid_at,
            ]);

            DB::table('creative_commissions')->whereIn('id', $rows->pluck('id'))->update(['creative_invoice_id' => $invoiceId]);
        }
    }

    public function down(): void
    {
        Schema::table('creative_commissions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('creative_invoice_id');
        });

        Schema::dropIfExists('creative_invoices');
    }
};
