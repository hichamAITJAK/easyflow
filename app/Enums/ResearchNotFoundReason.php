<?php

namespace App\Enums;

/** Why a fulfilment manager could not find a researched product. */
enum ResearchNotFoundReason: string
{
    case NO_SUPPLIER = 'no_supplier';
    case PRICE_TOO_HIGH = 'price_too_high';
    case BAD_QUALITY = 'bad_quality';
    case OUT_OF_STOCK = 'out_of_stock';
    case OTHER = 'other';
}
