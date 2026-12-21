<?php

declare(strict_types=1);

namespace App\Input;

/** Raw values of one data row, columns B–J, as read from the spreadsheet. */
final readonly class SpreadsheetRow
{
    public function __construct(
        public int $rowNumber,
        public string $kp,
        public PersonName $missing,
        public string $missingBirthday,
        public PersonName $owner,
    ) {
    }

    public function isEmpty(): bool
    {
        return '' === $this->kp
            && '' === $this->missing->full()
            && '' === $this->missingBirthday
            && '' === $this->owner->full();
    }
}
