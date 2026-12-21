<?php

declare(strict_types=1);

namespace App\Spreadsheet;

use App\Entity\Job;
use App\Enum\RowStatus;
use App\Repository\JobRowRepository;
use App\Rules\ResultColumns;

/** Copies the uploaded workbook and fills the output columns from processed rows. */
final class ResultWriter
{
    public function __construct(private readonly JobRowRepository $rows)
    {
    }

    public function write(Job $job, string $inputPath, string $outputPath): void
    {
        $book = Workbook::open($inputPath);

        foreach (ResultColumns::HEADERS as $column => [$title, $fallbacks]) {
            $book->setTextIfBlank("{$column}1", $title, $fallbacks);
        }

        foreach ($this->rows->iterateForJob($job) as $row) {
            $n = $row->getRowNumber();

            if (RowStatus::Failed === $row->getStatus()) {
                $book->setText("N{$n}", 'Не вдалося перевірити: '.($row->getLastError() ?? 'невідома помилка'), ResultColumns::styleFallbacks('N', $n));
                continue;
            }

            foreach ($row->getOutput() ?? [] as $column => $value) {
                $book->setText("{$column}{$n}", $value, ResultColumns::styleFallbacks($column, $n));
            }
        }

        $book->saveAs($outputPath);
    }
}
