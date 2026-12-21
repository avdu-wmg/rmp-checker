<?php

declare(strict_types=1);

namespace App\Enum;

enum JobStatus: string
{
    /** File uploaded, rows are being imported by a worker. */
    case Importing = 'importing';
    /** Rows imported, waiting for an agent of the owner to claim them. */
    case Queued = 'queued';
    /** At least one row has been claimed. */
    case Running = 'running';
    /** Agent reported AUTH_REQUIRED or LAYOUT_CHANGED; operator action needed. */
    case Paused = 'paused';
    /** Stopped by the operator; pending rows are not handed out. */
    case Stopped = 'stopped';
    /** All rows finished, result file is being generated. */
    case Finalizing = 'finalizing';
    case Completed = 'completed';
    case Failed = 'failed';

    public function label(): string
    {
        return match ($this) {
            self::Importing => 'Імпорт рядків',
            self::Queued => 'В черзі',
            self::Running => 'Обробка',
            self::Paused => 'Призупинено',
            self::Stopped => 'Зупинено',
            self::Finalizing => 'Формування XLSX',
            self::Completed => 'Завершено',
            self::Failed => 'Помилка',
        };
    }

    public function isClaimable(): bool
    {
        return \in_array($this, [self::Queued, self::Running], true);
    }

    public function isTerminal(): bool
    {
        return \in_array($this, [self::Completed, self::Failed], true);
    }
}
