<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Product research: cards the super admin gives a fulfilment manager, a
 * product to find (to test it, or to make a sample). Platform-wide like
 * Creatives: no business. Each card has its images, a checklist and a
 * comment thread; the two `*_seen_at` columns tell each side what is new.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('research_tasks', function (Blueprint $table) {
            $table->id();
            $table->string('title');
            $table->text('description')->nullable();
            $table->text('notes')->nullable();
            $table->string('kind', 16);
            $table->string('status', 16)->default('todo')->index();
            $table->date('due_on')->nullable();
            $table->json('links')->nullable();
            $table->foreignId('assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('completed_at')->nullable();
            // The last change by either side, and when each side last looked.
            $table->timestamp('activity_at')->nullable();
            $table->unsignedBigInteger('activity_by')->nullable();
            $table->timestamp('admin_seen_at')->nullable();
            $table->timestamp('assignee_seen_at')->nullable();
            $table->timestamps();
        });

        Schema::create('research_task_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('research_task_id')->constrained('research_tasks')->cascadeOnDelete();
            $table->string('body');
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamp('done_at')->nullable();
            $table->foreignId('done_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('research_task_comments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('research_task_id')->constrained('research_tasks')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('body')->nullable();
            $table->timestamps();
        });

        // Images of the card (no comment) or of one comment.
        Schema::create('research_task_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('research_task_id')->constrained('research_tasks')->cascadeOnDelete();
            $table->foreignId('research_task_comment_id')->nullable()->constrained('research_task_comments')->cascadeOnDelete();
            $table->string('path');
            $table->string('original_name', 200);
            $table->string('mime_type', 100)->nullable();
            $table->unsignedInteger('size')->default(0);
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('research_task_files');
        Schema::dropIfExists('research_task_comments');
        Schema::dropIfExists('research_task_items');
        Schema::dropIfExists('research_tasks');
    }
};
