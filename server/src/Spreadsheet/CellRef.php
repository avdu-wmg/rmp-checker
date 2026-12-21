<?php

declare(strict_types=1);

namespace App\Spreadsheet;

final class CellRef
{
    public static function column(string $ref): string
    {
        return preg_match('/^([A-Z]+)\d+$/i', $ref, $m) ? strtoupper($m[1]) : '';
    }

    public static function row(string $ref): int
    {
        return preg_match('/^[A-Z]+(\d+)$/i', $ref, $m) ? (int) $m[1] : 0;
    }

    public static function columnToNumber(string $letters): int
    {
        $value = 0;
        foreach (str_split(strtoupper($letters)) as $char) {
            $value = $value * 26 + (\ord($char) - 64);
        }

        return $value;
    }

    public static function numberToColumn(int $value): string
    {
        $out = '';
        while ($value > 0) {
            --$value;
            $out = \chr(65 + ($value % 26)).$out;
            $value = intdiv($value, 26);
        }

        return $out;
    }
}
