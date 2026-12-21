<?php

declare(strict_types=1);

namespace App\Input;

/**
 * Validates and normalizes a spreadsheet row before it is queued.
 * Produces the same notes the legacy extension wrote into column N.
 */
final class RowPreparer
{
    public const string NOTE_BAD_DATE = 'Помилка в даті';
    public const string NOTE_NON_UKRAINIAN = 'Виявлено символи не українського алфавіту';
    public const string NOTE_APOSTROPHE = 'Знайдено апостроф — перевірте вірність даних';

    public function prepare(SpreadsheetRow $row): PreparedRow
    {
        $missingNotes = [];
        $ownerNotes = [];
        $missing = null;
        $owner = null;

        if ($row->missing->isComplete() && '' !== $row->missingBirthday) {
            $raw = ltrim($row->missingBirthday, "'");
            $birthday = TextNormalizer::normalizeDate($row->missingBirthday);

            if (!TextNormalizer::isValidDate($birthday)) {
                $missingNotes[] = self::NOTE_BAD_DATE;
            } elseif ($raw !== $birthday) {
                $missingNotes[] = \sprintf('Дата виправлена: %s → %s', $raw, $birthday);
            }

            $missingNotes = [...$missingNotes, ...$this->nameNotes($row->missing)];
            $missing = $row->missing->toArray() + ['birthday' => $birthday];
        }

        if ($row->owner->isComplete()) {
            $ownerNotes = $this->nameNotes($row->owner);
            $owner = $row->owner->toArray();
        }

        return new PreparedRow(
            $row->rowNumber,
            ['kp' => $row->kp, 'missing' => $missing, 'owner' => $owner],
            ['missing' => $missingNotes, 'owner' => $ownerNotes],
        );
    }

    /** @return list<string> */
    private function nameNotes(PersonName $name): array
    {
        $notes = [];
        $full = $name->full();

        if (TextNormalizer::hasNonUkrainianChars($full)) {
            $notes[] = self::NOTE_NON_UKRAINIAN;
        }
        if (TextNormalizer::hasNonStandardApostrophe($full)) {
            $notes[] = self::NOTE_APOSTROPHE;
        }

        return $notes;
    }
}
