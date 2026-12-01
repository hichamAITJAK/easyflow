<?php

namespace App\Console\Commands;

use App\Models\Message;
use App\Services\Operations\Messages\TeamChat;
use Illuminate\Console\Command;

/**
 * Removes team messages older than the keeping period, with their photos,
 * and the conversations left empty. Runs every day (see routes/console.php).
 */
class PruneMessagesCommand extends Command
{
    protected $signature = 'messages:prune';

    protected $description = 'Delete team messages older than the keeping period, with their photos';

    public function handle(TeamChat $chat): int
    {
        $removed = $chat->prune();

        $this->info("Removed {$removed} messages older than ".Message::KEEP_DAYS.' days.');

        return self::SUCCESS;
    }
}
