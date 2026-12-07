<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Own delivery is gone: no delivery guy role, no cash hand-overs. Drops
 * the hand-over table, the order and user columns, and the delivery guy
 * accounts themselves (their pay rules and ledger lines go with them).
 * Their old parcels stay, with no carrier.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('orders', 'delivery_cash_settlement_id')) {
            Schema::table('orders', function (Blueprint $table) {
                $table->dropConstrainedForeignId('delivery_cash_settlement_id');
            });
        }

        Schema::dropIfExists('delivery_cash_settlements');

        if (Schema::hasColumn('orders', 'delivery_guy_id')) {
            // MySQL: the foreign key leans on the index, so it goes first.
            Schema::table('orders', function (Blueprint $table) {
                $table->dropForeign(['delivery_guy_id']);
            });

            Schema::table('orders', function (Blueprint $table) {
                $table->dropIndex(['delivery_guy_id', 'delivery_status']);
                $table->dropColumn('delivery_guy_id');
            });
        }

        DB::table('users')->where('role', 'delivery_guy')->delete();

        if (Schema::hasColumn('users', 'delivery_city')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('delivery_city');
            });
        }
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('delivery_city', 100)->nullable()->after('role');
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->foreignId('delivery_guy_id')->nullable()->after('delivery_account_id')
                ->constrained('users')->nullOnDelete();
            $table->index(['delivery_guy_id', 'delivery_status']);
        });

        Schema::create('delivery_cash_settlements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained('businesses')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('settled_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->decimal('amount', 12, 2);
            $table->decimal('received_amount', 12, 2)->nullable();
            $table->decimal('difference_amount', 12, 2)->default(0);
            $table->decimal('balance_after', 12, 2)->default(0);
            $table->unsignedInteger('parcels_count');
            $table->string('status')->default('reconciled');
            $table->string('note')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['business_id', 'user_id', 'created_at']);
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->foreignId('delivery_cash_settlement_id')->nullable()->after('delivery_guy_id')
                ->constrained('delivery_cash_settlements')->nullOnDelete();
        });
    }
};
