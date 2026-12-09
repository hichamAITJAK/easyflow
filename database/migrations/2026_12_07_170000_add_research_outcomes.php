<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Product research, the fulfilment manager's side: what he found (price,
 * supplier, delivery time, a note) or why he found nothing, a timeline of
 * what happened to the card, and comments that can be edited.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('research_tasks', function (Blueprint $table) {
            $table->decimal('result_price', 10, 2)->nullable()->after('completed_at');
            $table->string('result_supplier')->nullable()->after('result_price');
            $table->unsignedSmallInteger('result_delivery_days')->nullable()->after('result_supplier');
            $table->text('result_note')->nullable()->after('result_delivery_days');
            $table->string('not_found_reason', 32)->nullable()->after('result_note');
            $table->text('not_found_details')->nullable()->after('not_found_reason');
        });

        Schema::table('research_task_comments', function (Blueprint $table) {
            $table->timestamp('edited_at')->nullable()->after('body');
        });

        // What happened to a card, shown among its comments.
        Schema::create('research_task_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('research_task_id')->constrained('research_tasks')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('type', 16);
            $table->string('status', 16)->nullable();
            $table->json('data')->nullable();
            $table->timestamp('created_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('research_task_events');

        Schema::table('research_task_comments', function (Blueprint $table) {
            $table->dropColumn('edited_at');
        });

        Schema::table('research_tasks', function (Blueprint $table) {
            $table->dropColumn(['result_price', 'result_supplier', 'result_delivery_days', 'result_note', 'not_found_reason', 'not_found_details']);
        });
    }
};
