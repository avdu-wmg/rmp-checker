<?php

declare(strict_types=1);

namespace App\Enum;

enum UserRole: string
{
    case Operator = 'ROLE_OPERATOR';
    case Admin = 'ROLE_ADMIN';

    public function label(): string
    {
        return match ($this) {
            self::Operator => 'Оператор',
            self::Admin => 'Адміністратор',
        };
    }
}
