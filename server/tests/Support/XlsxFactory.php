<?php

declare(strict_types=1);

namespace App\Tests\Support;

/**
 * Builds minimal but valid XLSX packages for tests, with shared strings,
 * a styled cell and a numeric date, like files exported from Excel.
 */
final class XlsxFactory
{
    /**
     * @param array<string, string|int|float> $cells  e.g. ['C3' => 'ТЕСТОВИЙ', 'F3' => 29252]
     * @param array<string, int>              $styles cell => style index
     */
    public static function create(array $cells, array $styles = []): string
    {
        $path = tempnam(sys_get_temp_dir(), 'xlsx_').'.xlsx';

        $shared = [];
        $rows = [];
        foreach ($cells as $ref => $value) {
            if (!preg_match('/^([A-Z]+)(\d+)$/', $ref, $m)) {
                throw new \InvalidArgumentException("Bad cell reference {$ref}.");
            }
            $style = isset($styles[$ref]) ? \sprintf(' s="%d"', $styles[$ref]) : '';
            if (\is_string($value)) {
                $index = array_search($value, $shared, true);
                if (false === $index) {
                    $shared[] = $value;
                    $index = \count($shared) - 1;
                }
                $xml = \sprintf('<c r="%s" t="s"%s><v>%d</v></c>', $ref, $style, $index);
            } else {
                $xml = \sprintf('<c r="%s"%s><v>%s</v></c>', $ref, $style, $value);
            }
            $rows[(int) $m[2]][] = $xml;
        }
        ksort($rows);

        $sheetData = '';
        foreach ($rows as $n => $rowCells) {
            $sheetData .= \sprintf('<row r="%d">%s</row>', $n, implode('', $rowCells));
        }

        $sst = '';
        foreach ($shared as $s) {
            $sst .= '<si><t>'.htmlspecialchars($s, \ENT_XML1).'</t></si>';
        }

        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Аркуш1" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
        $zip->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/></font><font><b/><sz val="11"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>');
        $zip->addFromString('xl/sharedStrings.xml', \sprintf('<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="%1$d" uniqueCount="%1$d">%2$s</sst>', \count($shared), $sst));
        $zip->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:J10"/><sheetData>'.$sheetData.'</sheetData></worksheet>');
        $zip->close();

        return $path;
    }

    /** Row 3 of a typical operator file. 29252 = 01.02.1980 as an Excel serial date. */
    public static function typical(): string
    {
        return self::create([
            'B1' => 'КП', 'C1' => 'Прізвище', 'P1' => 'Примітка',
            'B3' => '12024000000000001',
            'C3' => 'ТЕСТОВИЙ', 'D3' => 'ІВАН', 'E3' => 'ПЕТРОВИЧ', 'F3' => 29252,
            'H3' => 'ТЕСТОВА', 'I3' => 'МАРІЯ', 'J3' => 'ІВАНІВНА',
            'C4' => 'ПРИКЛАДНИЙ', 'D4' => 'ОЛЕГ', 'E4' => 'СЕРГІЙОВИЧ', 'F4' => "'5.6.1975",
        ], ['P1' => 1]);
    }
}
