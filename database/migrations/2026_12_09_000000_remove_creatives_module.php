<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Creatives module is gone: its tables, the editors' pay (platform
 * commissions and invoices, and any old business ledger rows), and the
 * creatives editors themselves.
 *
 * Their sessions are removed by hand: that table has no foreign key.
 *
 * There is no way back for the data. down() only brings the empty tables
 * back.
 */
return new class extends Migration
{
    public function up(): void
    {
        // The platform's editor pay first: it points at the requests and
        // at the editors.
        Schema::dropIfExists('creative_commissions');
        Schema::dropIfExists('creative_invoices');

        DB::table('commission_ledger_entries')->where('entry_type', 'creative')->delete();

        if (Schema::hasColumn('commission_ledger_entries', 'content_request_id')) {
            Schema::table('commission_ledger_entries', function (Blueprint $table) {
                $table->dropConstrainedForeignId('content_request_id');
            });
        }

        Schema::dropIfExists('content_request_items');
        Schema::dropIfExists('content_requests');
        Schema::dropIfExists('creative_product_editor');
        Schema::dropIfExists('creative_products');

        $editors = DB::table('users')->where('role', 'creatives_editor')->pluck('id');

        foreach ($editors->chunk(500) as $ids) {
            DB::table('sessions')->whereIn('user_id', $ids->all())->delete();
            DB::table('users')->whereIn('id', $ids->all())->delete();
        }
    }

    /**
     * The empty tables, as the creatives migrations before this one left
     * them.
     */
    public function down(): void
    {
        if (Schema::hasTable('creative_products')) {
            return;
        }

        foreach ([
            '2026_10_09_000000_create_creatives_tables.php',
            '2026_12_07_110000_make_creatives_platform_wide.php',
            '2026_12_07_120000_create_creative_invoices.php',
        ] as $migration) {
            (require database_path('migrations/'.$migration))->up();
        }
    }
};
