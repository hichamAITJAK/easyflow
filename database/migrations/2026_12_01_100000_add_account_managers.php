<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Account managers: platform staff who each look after several businesses
 * and are paid by the platform, not by those businesses.
 *
 * - A business has at most one account manager, and the amount he earns
 *   for each of its delivered orders.
 * - His own users row carries no business: the one he has open lives in
 *   `active_business_id`, so he never shows among a business's users and
 *   is not deleted with one.
 * - What the platform owes him is its own ledger, outside every business.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->foreignId('active_business_id')->nullable()->after('business_id')
                ->constrained('businesses')->nullOnDelete();
        });

        Schema::table('businesses', function (Blueprint $table) {
            $table->foreignId('account_manager_id')->nullable()->after('status')
                ->constrained('users')->nullOnDelete();
            $table->decimal('account_manager_commission', 10, 2)->nullable()->after('account_manager_id');
        });

        Schema::create('account_manager_profiles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('payment_mode'); // salary, commission, salary_and_commission
            $table->decimal('salary_amount', 10, 2)->nullable();
            $table->string('salary_period')->nullable(); // weekly, monthly
            $table->timestamps();
        });

        Schema::create('account_manager_ledger_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('account_manager_id')->constrained('users')->cascadeOnDelete();
            // Kept when the business or the order goes: the money was earned.
            $table->foreignId('business_id')->nullable()->constrained('businesses')->nullOnDelete();
            $table->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->string('entry_type'); // commission, reversal, salary
            // Signed: a reversal is the commission taken back.
            $table->decimal('amount', 10, 2);
            $table->string('note')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->timestamps();

            $table->index(['account_manager_id', 'paid_at']);
            $table->index(['order_id', 'entry_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('account_manager_ledger_entries');
        Schema::dropIfExists('account_manager_profiles');

        Schema::table('businesses', function (Blueprint $table) {
            $table->dropConstrainedForeignId('account_manager_id');
            $table->dropColumn('account_manager_commission');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('active_business_id');
        });
    }
};
