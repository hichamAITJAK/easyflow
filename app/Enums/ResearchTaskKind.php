<?php

namespace App\Enums;

/** Why a product is researched: to test it, or to make a sample of it. */
enum ResearchTaskKind: string
{
    case TEST = 'test';
    case SAMPLE = 'sample';
}
