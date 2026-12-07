<?php

namespace App\Enums;

/** What a stored business login opens. */
enum AccessKind: string
{
    case COURIER = 'courier';
    case STORE = 'store';
    case BANK = 'bank';
    case EMAIL = 'email';
    case SOCIAL = 'social';
    case OTHER = 'other';
}
