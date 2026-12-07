<?php

namespace App\Models;

use App\Enums\CreativeProductStatus;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * A product brief in the Creatives module — identity only (name, kind,
 * links, description, editors, lifecycle). The super admin's, on the
 * platform: it belongs to no business. Every workload lives on its
 * content requests, never here; works_count / last_push_at are
 * denormalised from validated requests.
 *
 * @property int $id
 * @property string $name
 * @property string $kind
 * @property array<int, string> $links
 * @property string|null $description
 * @property CreativeProductStatus $status
 * @property int $works_count
 * @property Carbon|null $last_push_at
 */
#[Fillable(['name', 'kind', 'links', 'description', 'status', 'works_count', 'last_push_at'])]
class CreativeProduct extends Model
{
    protected function casts(): array
    {
        return [
            'links' => 'array',
            'status' => CreativeProductStatus::class,
            'last_push_at' => 'datetime',
        ];
    }

    /** @return BelongsToMany<User, $this> */
    public function editors(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'creative_product_editor');
    }

    /** @return HasMany<ContentRequest, $this> */
    public function requests(): HasMany
    {
        return $this->hasMany(ContentRequest::class);
    }
}
