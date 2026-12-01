<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Team messages: conversations between two people of one business.
     *
     * A conversation is one row per pair, the smaller user id first, so the
     * same two people can never hold two of them. Deleting a user or a
     * business deletes its conversations and their messages with it.
     */
    public function up(): void
    {
        Schema::create('conversations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_low_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('user_high_id')->constrained('users')->cascadeOnDelete();
            // The last message each side has read: unread is whatever came
            // after it, so the count can never drift.
            $table->unsignedBigInteger('low_last_read_id')->default(0);
            $table->unsignedBigInteger('high_last_read_id')->default(0);
            $table->timestamp('last_message_at')->nullable();
            $table->timestamps();

            $table->unique(['business_id', 'user_low_id', 'user_high_id']);
            $table->index(['business_id', 'last_message_at']);
            $table->index('user_high_id');
        });

        Schema::create('messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('conversation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sender_id')->constrained('users')->cascadeOnDelete();
            $table->text('body')->nullable();
            // What was first sent, kept when the text is edited.
            $table->text('original_body')->nullable();
            $table->timestamp('edited_at')->nullable();
            $table->foreignId('reply_to_id')->nullable()->constrained('messages')->nullOnDelete();
            $table->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            // One photo per message, on the private disk.
            $table->string('image_path')->nullable();
            $table->string('image_mime', 50)->nullable();
            $table->unsignedInteger('image_size')->nullable();
            $table->unsignedSmallInteger('image_width')->nullable();
            $table->unsignedSmallInteger('image_height')->nullable();
            $table->timestamp('deleted_at')->nullable();
            $table->foreignId('deleted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['conversation_id', 'id']);
            $table->index(['conversation_id', 'updated_at']);
            // The daily clean-up reads by age.
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('messages');
        Schema::dropIfExists('conversations');
    }
};
