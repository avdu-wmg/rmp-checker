<?php

declare(strict_types=1);

namespace App\Spreadsheet;

/**
 * Minimal XLSX editor that changes cells of the first sheet in place.
 *
 * Unlike a full spreadsheet library it never rewrites styles, conditional
 * formatting, drawings or other parts of the package: only the first
 * worksheet XML is replaced on save. This keeps operators' files intact.
 */
final class Workbook
{
    private const string NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    private const string REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    private const string XML_NS = 'http://www.w3.org/XML/1998/namespace';

    private \DOMElement $sheetData;

    /** @var array<int, \DOMElement> */
    private array $rows = [];

    /** @var array<string, \DOMElement> */
    private array $cells = [];

    /**
     * @param list<string> $sharedStrings
     */
    private function __construct(
        private readonly string $path,
        private readonly \DOMDocument $sheetDoc,
        private readonly string $sheetPath,
        private readonly array $sharedStrings,
        private readonly bool $date1904,
    ) {
        $this->reindex();
    }

    public static function open(string $path): self
    {
        $zip = new \ZipArchive();
        if (true !== $zip->open($path, \ZipArchive::RDONLY)) {
            throw new SpreadsheetException('Файл не схожий на коректний XLSX.');
        }

        try {
            $workbookXml = $zip->getFromName('xl/workbook.xml');
            $relsXml = $zip->getFromName('xl/_rels/workbook.xml.rels');
            if (false === $workbookXml || false === $relsXml) {
                throw new SpreadsheetException('Файл не схожий на коректний XLSX.');
            }

            $workbookDoc = self::parseXml($workbookXml, 'xl/workbook.xml');
            $relsDoc = self::parseXml($relsXml, 'xl/_rels/workbook.xml.rels');

            $firstSheet = $workbookDoc->getElementsByTagNameNS(self::NS, 'sheet')->item(0);
            if (!$firstSheet instanceof \DOMElement) {
                throw new SpreadsheetException('У книзі немає аркушів.');
            }

            $relationId = $firstSheet->getAttributeNS(self::REL_NS, 'id');
            $target = null;
            foreach ($relsDoc->getElementsByTagName('Relationship') as $relation) {
                if ($relation->getAttribute('Id') === $relationId) {
                    $target = $relation->getAttribute('Target');
                    break;
                }
            }
            if (null === $target) {
                throw new SpreadsheetException('Не знайдено файл першого аркуша.');
            }

            $sheetPath = self::resolveTarget('xl/workbook.xml', $target);
            $sheetXml = $zip->getFromName($sheetPath);
            if (false === $sheetXml) {
                throw new SpreadsheetException(\sprintf('Не знайдено %s.', $sheetPath));
            }

            $sharedStrings = [];
            $stringsXml = $zip->getFromName('xl/sharedStrings.xml');
            if (false !== $stringsXml) {
                $stringsDoc = self::parseXml($stringsXml, 'xl/sharedStrings.xml');
                foreach ($stringsDoc->getElementsByTagNameNS(self::NS, 'si') as $si) {
                    $text = '';
                    foreach ($si->getElementsByTagNameNS(self::NS, 't') as $t) {
                        $text .= $t->textContent;
                    }
                    $sharedStrings[] = $text;
                }
            }

            $workbookPr = $workbookDoc->getElementsByTagNameNS(self::NS, 'workbookPr')->item(0);
            $date1904 = $workbookPr instanceof \DOMElement
                && \in_array(strtolower($workbookPr->getAttribute('date1904')), ['1', 'true'], true);

            return new self($path, self::parseXml($sheetXml, $sheetPath), $sheetPath, $sharedStrings, $date1904);
        } finally {
            $zip->close();
        }
    }

    public function get(string $ref): string|int|float
    {
        $cell = $this->cells[strtoupper($ref)] ?? null;
        if (null === $cell) {
            return '';
        }

        $type = $cell->getAttribute('t') ?: 'n';
        if ('inlineStr' === $type) {
            $text = '';
            foreach ($cell->getElementsByTagNameNS(self::NS, 't') as $t) {
                $text .= $t->textContent;
            }

            return $text;
        }

        $valueNode = $cell->getElementsByTagNameNS(self::NS, 'v')->item(0);
        $value = null === $valueNode ? '' : $valueNode->textContent;

        return match (true) {
            's' === $type => $this->sharedStrings[(int) $value] ?? '',
            'b' === $type => '1' === $value ? 'TRUE' : 'FALSE',
            \in_array($type, ['str', 'd', 'e'], true) => $value,
            '' === $value => '',
            is_numeric($value) => $value + 0,
            default => $value,
        };
    }

    public function getText(string $ref): string
    {
        return (string) $this->get($ref);
    }

    /** Returns the cell as DD.MM.YYYY when it is a serial date, raw text otherwise. */
    public function getDate(string $ref): string
    {
        $value = $this->get($ref);
        if (\is_int($value) || \is_float($value)) {
            $epoch = $this->date1904 ? gmmktime(0, 0, 0, 1, 1, 1904) : gmmktime(0, 0, 0, 12, 30, 1899);

            return gmdate('d.m.Y', $epoch + (int) round($value * 86400));
        }

        return $value;
    }

    /** @return list<int> */
    public function rowNumbersFrom(int $startRow): array
    {
        $numbers = array_filter(array_keys($this->rows), static fn (int $n): bool => $n >= $startRow);
        sort($numbers);

        return $numbers;
    }

    /** @param list<string> $styleFallbackRefs cells whose style is copied when the target cell is new */
    public function setText(string $ref, string $value, array $styleFallbackRefs = []): void
    {
        $ref = strtoupper($ref);
        $cell = $this->ensureCell($ref, $styleFallbackRefs);

        while ($cell->firstChild) {
            $cell->removeChild($cell->firstChild);
        }
        $cell->setAttribute('t', 'inlineStr');

        $inline = $this->sheetDoc->createElementNS(self::NS, 'is');
        $text = $this->sheetDoc->createElementNS(self::NS, 't');
        if (preg_match('/^\s|\s$|\s{2,}/u', $value)) {
            $text->setAttributeNS(self::XML_NS, 'xml:space', 'preserve');
        }
        $text->appendChild($this->sheetDoc->createTextNode($value));
        $inline->appendChild($text);
        $cell->appendChild($inline);

        $this->expandDimension($ref);
    }

    /** @param list<string> $styleFallbackRefs */
    public function setTextIfBlank(string $ref, string $value, array $styleFallbackRefs = []): void
    {
        if ('' === trim($this->getText($ref))) {
            $this->setText($ref, $value, $styleFallbackRefs);
        }
    }

    /** Writes a copy of the original package with the modified sheet to $targetPath. */
    public function saveAs(string $targetPath): void
    {
        if (!copy($this->path, $targetPath)) {
            throw new SpreadsheetException('Не вдалося створити файл результату.');
        }

        $zip = new \ZipArchive();
        if (true !== $zip->open($targetPath)) {
            throw new SpreadsheetException('Не вдалося відкрити файл результату.');
        }

        $xml = $this->sheetDoc->saveXML();
        if (false === $xml) {
            throw new SpreadsheetException('Не вдалося серіалізувати аркуш.');
        }

        $zip->addFromString($this->sheetPath, $xml);
        $zip->setCompressionName($this->sheetPath, \ZipArchive::CM_DEFLATE, 6);
        $zip->close();
    }

    private function reindex(): void
    {
        $sheetData = $this->sheetDoc->getElementsByTagNameNS(self::NS, 'sheetData')->item(0);
        if (!$sheetData instanceof \DOMElement) {
            throw new SpreadsheetException('Аркуш не містить sheetData.');
        }
        $this->sheetData = $sheetData;
        $this->rows = [];
        $this->cells = [];

        foreach ($sheetData->childNodes as $row) {
            if (!$row instanceof \DOMElement || 'row' !== $row->localName) {
                continue;
            }
            $number = (int) $row->getAttribute('r');
            if ($number > 0) {
                $this->rows[$number] = $row;
            }
            foreach ($row->childNodes as $cell) {
                if ($cell instanceof \DOMElement && 'c' === $cell->localName && '' !== $cell->getAttribute('r')) {
                    $this->cells[strtoupper($cell->getAttribute('r'))] = $cell;
                }
            }
        }
    }

    private function ensureRow(int $number): \DOMElement
    {
        if (isset($this->rows[$number])) {
            return $this->rows[$number];
        }

        $row = $this->sheetDoc->createElementNS(self::NS, 'row');
        $row->setAttribute('r', (string) $number);
        $row->setAttribute('spans', '1:20');

        $next = null;
        foreach ($this->rows as $rowNumber => $candidate) {
            if ($rowNumber > $number && (null === $next || $rowNumber < (int) $next->getAttribute('r'))) {
                $next = $candidate;
            }
        }

        $this->sheetData->insertBefore($row, $next);
        $this->rows[$number] = $row;

        return $row;
    }

    /** @param list<string> $styleFallbackRefs */
    private function ensureCell(string $ref, array $styleFallbackRefs): \DOMElement
    {
        if (isset($this->cells[$ref])) {
            return $this->cells[$ref];
        }

        $colNumber = CellRef::columnToNumber(CellRef::column($ref));
        $row = $this->ensureRow(CellRef::row($ref));

        $cell = $this->sheetDoc->createElementNS(self::NS, 'c');
        $cell->setAttribute('r', $ref);

        foreach ($styleFallbackRefs as $fallbackRef) {
            $fallback = $this->cells[strtoupper($fallbackRef)] ?? null;
            if (null !== $fallback && $fallback->hasAttribute('s')) {
                $cell->setAttribute('s', $fallback->getAttribute('s'));
                break;
            }
        }

        $next = null;
        foreach ($row->childNodes as $candidate) {
            if ($candidate instanceof \DOMElement && 'c' === $candidate->localName
                && CellRef::columnToNumber(CellRef::column($candidate->getAttribute('r'))) > $colNumber) {
                $next = $candidate;
                break;
            }
        }

        $row->insertBefore($cell, $next);
        $row->setAttribute('spans', '1:'.max(20, $colNumber));
        $this->cells[$ref] = $cell;

        return $cell;
    }

    private function expandDimension(string $ref): void
    {
        $dimension = $this->sheetDoc->getElementsByTagNameNS(self::NS, 'dimension')->item(0);
        if (!$dimension instanceof \DOMElement) {
            return;
        }

        $current = $dimension->getAttribute('ref') ?: 'A1';
        $end = str_contains($current, ':') ? explode(':', $current)[1] : $current;
        $maxCol = max(CellRef::columnToNumber(CellRef::column($end)), CellRef::columnToNumber(CellRef::column($ref)));
        $maxRow = max(CellRef::row($end), CellRef::row($ref));

        $dimension->setAttribute('ref', 'A1:'.CellRef::numberToColumn($maxCol).$maxRow);
    }

    private static function parseXml(string $xml, string $label): \DOMDocument
    {
        $previous = libxml_use_internal_errors(true);
        try {
            $doc = new \DOMDocument();
            // LIBXML_NONET: never fetch external entities from uploaded files.
            if (!$doc->loadXML($xml, \LIBXML_NONET | \LIBXML_COMPACT | \LIBXML_PARSEHUGE)) {
                $error = libxml_get_last_error();
                throw new SpreadsheetException(\sprintf('Некоректний XML у %s: %s', $label, false === $error ? 'unknown error' : trim($error->message)));
            }

            return $doc;
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previous);
        }
    }

    private static function resolveTarget(string $baseFile, string $target): string
    {
        $path = str_starts_with($target, '/')
            ? $target
            : substr($baseFile, 0, (int) strrpos($baseFile, '/') + 1).$target;

        $parts = [];
        foreach (explode('/', ltrim($path, '/')) as $part) {
            if ('' === $part || '.' === $part) {
                continue;
            }
            if ('..' === $part) {
                array_pop($parts);
            } else {
                $parts[] = $part;
            }
        }

        return implode('/', $parts);
    }
}
