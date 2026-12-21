<?php

declare(strict_types=1);

namespace App\Tests\Unit\Spreadsheet;

use App\Input\RowExtractor;
use App\Spreadsheet\Workbook;
use App\Tests\Support\XlsxFactory;
use PHPUnit\Framework\TestCase;

final class WorkbookTest extends TestCase
{
    /** @var list<string> */
    private array $files = [];

    protected function tearDown(): void
    {
        array_map(static fn (string $f) => @unlink($f), $this->files);
    }

    public function testReadsSharedStringsAndSerialDates(): void
    {
        $book = Workbook::open($this->track(XlsxFactory::typical()));

        self::assertSame('ТЕСТОВИЙ', $book->getText('C3'));
        self::assertSame('01.02.1980', $book->getDate('F3'));
        self::assertSame("'5.6.1975", $book->getDate('F4'));
        self::assertSame('', $book->getText('Z99'));
    }

    public function testExtractsDataRowsFromStartRow(): void
    {
        $rows = (new RowExtractor())->extract(Workbook::open($this->track(XlsxFactory::typical())), 3);

        self::assertCount(2, $rows);
        self::assertSame(3, $rows[0]->rowNumber);
        self::assertSame('ТЕСТОВА', $rows[0]->owner->lastName);
        self::assertSame('', $rows[1]->owner->full());
    }

    public function testWritesCellsInPlaceAndKeepsOtherParts(): void
    {
        $input = $this->track(XlsxFactory::typical());
        $output = $this->track(tempnam(sys_get_temp_dir(), 'out_').'.xlsx');

        $book = Workbook::open($input);
        $book->setTextIfBlank('Q1', 'Анкета ЄВГ', ['P1']);
        $book->setTextIfBlank('C1', 'must not overwrite', []);
        $book->setText('T3', 'Потребує перевірки', ['P3']);
        $book->setText('Q7', '  пробіли  ');
        $book->saveAs($output);

        $reopened = Workbook::open($output);
        self::assertSame('Анкета ЄВГ', $reopened->getText('Q1'));
        self::assertSame('Прізвище', $reopened->getText('C1'));
        self::assertSame('Потребує перевірки', $reopened->getText('T3'));
        self::assertSame('  пробіли  ', $reopened->getText('Q7'));
        self::assertSame([1, 3, 4, 7], $reopened->rowNumbersFrom(1));

        $zipIn = new \ZipArchive();
        $zipIn->open($input);
        $zipOut = new \ZipArchive();
        $zipOut->open($output);
        self::assertSame($zipIn->getFromName('xl/styles.xml'), $zipOut->getFromName('xl/styles.xml'));

        $sheet = (string) $zipOut->getFromName('xl/worksheets/sheet1.xml');
        self::assertStringContainsString('<c r="Q1" s="1" t="inlineStr">', $sheet, 'style copied from P1');
        self::assertStringContainsString('<dimension ref="A1:T10"/>', $sheet);
        // Cells of a row must stay ordered by column for Excel to accept the file.
        self::assertMatchesRegularExpression('/<c r="P1"[^>]*>.*<c r="Q1"/s', $sheet);
    }

    public function testRejectsNonXlsx(): void
    {
        $path = $this->track(tempnam(sys_get_temp_dir(), 'bad_'));
        file_put_contents($path, 'not a zip');

        $this->expectException(\App\Spreadsheet\SpreadsheetException::class);
        Workbook::open($path);
    }

    private function track(string $path): string
    {
        $this->files[] = $path;

        return $path;
    }
}
