<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The super admin now writes too. With the admin of a business the
     * conversation belongs to that business, as before. With an account
     * manager it belongs to no business: both are platform staff.
     */
    public function up(): void
    {
        Schema::table('conversations', function (Blueprint $table) {
            $table->unsignedBigInteger('business_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Conversations of no business cannot go back into the column.
        Schema::table('conversations', function (Blueprint $table) {
            $table->unsignedBigInteger('business_id')->nullable(false)->change();
        });
    }
};
