<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fulfilment managers: platform staff who run the warehouse side of
 * several businesses. Like account managers, a business has at most one,
 * with the amount he earns on each of its delivered orders. His pay
 * profile and ledger share the account managers' tables.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('businesses', function (Blueprint $table) {
            $table->foreignId('fulfilment_manager_id')->nullable()->after('account_manager_commission')
                ->constrained('users')->nullOnDelete();
            $table->decimal('fulfilment_manager_commission', 10, 2)->nullable()->after('fulfilment_manager_id');
        });
    }

    public function down(): void
    {
        Schema::table('businesses', function (Blueprint $table) {
            $table->dropConstrainedForeignId('fulfilment_manager_id');
            $table->dropColumn('fulfilment_manager_commission');
        });
    }
};
