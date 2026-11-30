<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What a confirmation agent learns on the call and had nowhere to write:
 * a second number to reach the customer on, when they want the parcel,
 * and when to call them back.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            // Encrypted like the first phone, hence text.
            $table->text('customer_phone_secondary')->nullable()->after('customer_phone_hash');
            $table->string('preferred_delivery_time', 20)->nullable()->after('customer_city');
            $table->timestamp('callback_at')->nullable()->after('confirmation_status');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn(['customer_phone_secondary', 'preferred_delivery_time', 'callback_at']);
        });
    }
};
