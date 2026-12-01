<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Customer reviews: what a happy customer sent (a chat screenshot, a voice
 * message, a short video or plain words), kept against the product as
 * proof and as material for ads. Internal only.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained('businesses')->cascadeOnDelete();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            // Kept when the order goes: the review is about the product.
            $table->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->string('kind', 20); // screenshot, voice, video, text
            // The customer's words for a text review.
            $table->text('text')->nullable();
            // What a screenshot, voice message or video says, in short.
            $table->text('transcript')->nullable();
            $table->string('customer_name')->nullable();
            $table->string('customer_city')->nullable();
            $table->string('source', 20)->default('whatsapp');
            $table->string('note')->nullable();
            // The customer agreed to be used in ads.
            $table->boolean('consent')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['business_id', 'created_at']);
            $table->index(['business_id', 'product_id']);
            $table->index(['business_id', 'kind']);
        });

        Schema::create('review_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('review_id')->constrained('reviews')->cascadeOnDelete();
            // On the private disk: a screenshot shows the customer's name,
            // number and photo, so the file is never publicly reachable.
            $table->string('path');
            $table->string('original_name');
            $table->string('mime_type', 100)->nullable();
            $table->unsignedBigInteger('size')->default(0);
            // Seconds, for a voice message or a video.
            $table->decimal('duration', 6, 2)->nullable();
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('review_files');
        Schema::dropIfExists('reviews');
    }
};
