<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Creatives module is gone: its tables, the editors' pay rows, and the
 * creatives editors themselves.
 *
 * Every table that points at a user either deletes its rows with the user
 * or empties the reference, so deleting the editors also deletes their
 * ledger entries and invoices. Their sessions are removed by hand: that
 * table has no foreign key.
 *
 * There is no way back for the data. down() only brings the empty tables
 * back.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('commission_ledger_entries')->where('entry_type', 'creative')->delete();

        $editors = DB::table('users')->where('role', 'creatives_editor')->pluck('id');

        foreach ($editors->chunk(500) as $ids) {
            DB::table('sessions')->whereIn('user_id', $ids->all())->delete();
            DB::table('users')->whereIn('id', $ids->all())->delete();
        }

        // The original migration's down() drops the column and the four tables.
        (require database_path('migrations/2026_10_09_000000_create_creatives_tables.php'))->down();
    }

    public function down(): void
    {
        if (! Schema::hasTable('creative_products')) {
            (require database_path('migrations/2026_10_09_000000_create_creatives_tables.php'))->up();
        }
    }
};
