<?php

declare(strict_types=1);

namespace App\Tests\Unit\Input;

use App\Input\PersonName;
use App\Input\RowPreparer;
use App\Input\SpreadsheetRow;
use App\Input\TextNormalizer;
use PHPUnit\Framework\TestCase;

final class RowPreparerTest extends TestCase
{
    public function testDateIsNormalizedAndCorrectionNoted(): void
    {
        $prepared = (new RowPreparer())->prepare($this->row(birthday: "'1.2.1980"));

        self::assertSame('01.02.1980', $prepared->input['missing']['birthday'] ?? null);
        self::assertSame(['Дата виправлена: 1.2.1980 → 01.02.1980'], $prepared->notes['missing']);
    }

    public function testInvalidDateNoted(): void
    {
        $prepared = (new RowPreparer())->prepare($this->row(birthday: '31.02.1980'));

        self::assertContains(RowPreparer::NOTE_BAD_DATE, $prepared->notes['missing']);
    }

    public function testLatinLookalikesAndApostrophesAreFlagged(): void
    {
        $prepared = (new RowPreparer())->prepare($this->row(lastName: 'ВIТАЛЬОВИЧ', firstName: 'ДАР’Я'));

        self::assertContains(RowPreparer::NOTE_NON_UKRAINIAN, $prepared->notes['missing']);
        self::assertContains(RowPreparer::NOTE_APOSTROPHE, $prepared->notes['missing']);
    }

    public function testIncompleteOwnerIsSkipped(): void
    {
        $row = new SpreadsheetRow(5, '', new PersonName('', '', ''), '', new PersonName('ТЕСТОВА', '', 'ІВАНІВНА'));

        $prepared = (new RowPreparer())->prepare($row);

        self::assertNull($prepared->input['owner']);
        self::assertNull($prepared->input['missing']);
    }

    public function testNormalizeName(): void
    {
        self::assertSame("ВІТАЛЬОВИЧ Д'АРТАНЬЯН", TextNormalizer::normalizeName("  ВIТАЛЬОВИЧ\u{00A0}Д\u{2019}АРТАНЬЯН\u{200B} "));
    }

    private function row(string $lastName = 'ТЕСТОВИЙ', string $firstName = 'ІВАН', string $birthday = '01.02.1980'): SpreadsheetRow
    {
        return new SpreadsheetRow(3, '12024000000000001', new PersonName($lastName, $firstName, 'ПЕТРОВИЧ'), $birthday, new PersonName('ТЕСТОВА', 'МАРІЯ', 'ІВАНІВНА'));
    }
}
