<?php

declare(strict_types=1);

namespace App\Rules;

enum SourceStatus: string
{
    case Ok = 'ok';
    case Skipped = 'skipped';
    case HttpError = 'http_error';
}
