<?php

declare(strict_types=1);

namespace App\Input;

use App\Spreadsheet\Workbook;

/**
 * Column layout of the operators' spreadsheet:
 *   B  — criminal proceedings number (КП)
 *   C–F — missing person: surname, name, patronymic, birth date
 *   H–J — DNA sample owner: surname, name, patronymic
 */
final class RowExtractor
{
    /** @return list<SpreadsheetRow> */
    public function extract(Workbook $book, int $startRow): array
    {
        $rows = [];
        foreach ($book->rowNumbersFrom(max(1, $startRow)) as $n) {
            $row = new SpreadsheetRow(
                rowNumber: $n,
                kp: TextNormalizer::clean($book->getText("B{$n}")),
                missing: new PersonName(
                    TextNormalizer::clean($book->getText("C{$n}")),
                    TextNormalizer::clean($book->getText("D{$n}")),
                    TextNormalizer::clean($book->getText("E{$n}")),
                ),
                missingBirthday: TextNormalizer::clean($book->getDate("F{$n}")),
                owner: new PersonName(
                    TextNormalizer::clean($book->getText("H{$n}")),
                    TextNormalizer::clean($book->getText("I{$n}")),
                    TextNormalizer::clean($book->getText("J{$n}")),
                ),
            );

            if (!$row->isEmpty()) {
                $rows[] = $row;
            }
        }

        return $rows;
    }
}
