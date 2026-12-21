<?php

declare(strict_types=1);

namespace App\Enum;

enum AgentFailureCode: string
{
    case AuthRequired = 'AUTH_REQUIRED';
    case LayoutChanged = 'LAYOUT_CHANGED';
    case Network = 'NETWORK';
    case Unknown = 'UNKNOWN';

    /** Failures that will not fix themselves: pause the whole job. */
    public function pausesJob(): bool
    {
        return \in_array($this, [self::AuthRequired, self::LayoutChanged], true);
    }

    public function message(): string
    {
        return match ($this) {
            self::AuthRequired => 'Сесія реєстру завершена. Авторизуйтеся на rmp.mvs.gov.ua повторно.',
            self::LayoutChanged => 'Змінилася структура сторінки реєстру. Потрібне оновлення агента.',
            self::Network => 'Помилка мережі під час запиту до реєстру.',
            self::Unknown => 'Невідома помилка агента.',
        };
    }
}
