<?php

declare(strict_types=1);

namespace App\Enum;

enum RowStatus: string
{
    case Pending = 'pending';
    case Leased = 'leased';
    case Done = 'done';
    /** Gave up after max attempts; written to the result with a note. */
    case Failed = 'failed';
}
