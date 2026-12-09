<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The logins of a business: courier accounts, stores, bank accounts,
 * emails... The super admin writes them, the account manager of the
 * business reads them. Login, secret and notes are encrypted (text
 * columns: ciphertext is longer than the value).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('business_accesses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 30);
            $table->string('label');
            $table->string('url', 500)->nullable();
            $table->text('login')->nullable();
            $table->text('secret')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'kind']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('business_accesses');
    }
};
