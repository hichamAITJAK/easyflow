<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What a parcel costs, for couriers whose API quotes no price (Coliix,
     * Ameex) and for businesses that negotiated their own.
     *
     * courier_city_rates is the courier's public price list, per pickup
     * city. delivery_accounts.tariff is the business's own deal on one
     * account: a maximum delivery price, special cities, and what a refused
     * or returned parcel costs (see CourierTariffService).
     */
    public function up(): void
    {
        Schema::create('courier_city_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('courier_id')->constrained('delivery_courriers')->cascadeOnDelete();
            // Both keys are normalized names (lowercase, no accents), since
            // a courier's price list and its city list do not share ids.
            $table->string('pickup_key', 100);
            $table->string('city_key', 150);
            $table->string('city_name');
            $table->decimal('delivery_fee', 10, 2)->nullable();
            $table->decimal('return_fee', 10, 2)->nullable();
            $table->timestamps();

            $table->unique(['courier_id', 'pickup_key', 'city_key']);
        });

        Schema::table('delivery_accounts', function (Blueprint $table) {
            $table->json('tariff')->nullable()->after('webhook_secret');
        });
    }

    public function down(): void
    {
        Schema::table('delivery_accounts', function (Blueprint $table) {
            $table->dropColumn('tariff');
        });

        Schema::dropIfExists('courier_city_rates');
    }
};
