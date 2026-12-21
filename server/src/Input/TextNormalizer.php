<?php

declare(strict_types=1);

namespace App\Input;

/**
 * Text helpers shared by import validation and result computation.
 * Must stay in sync with agent/src/registry/normalize.ts.
 */
final class TextNormalizer
{
    /** Non-standard apostrophes that Excel or keyboards produce instead of U+0027. */
    public const string NON_STANDARD_APOSTROPHES = "\u{02BC}\u{02BB}\u{2018}\u{2019}\u{201A}\u{201B}\u{0060}\u{00B4}\u{FF07}";

    private const array LATIN_LOOKALIKES = [
        'I' => 'І', 'i' => 'і', 'A' => 'А', 'a' => 'а', 'C' => 'С', 'c' => 'с',
        'E' => 'Е', 'e' => 'е', 'H' => 'Н', 'h' => 'н', 'K' => 'К', 'k' => 'к',
        'M' => 'М', 'm' => 'м', 'O' => 'О', 'o' => 'о', 'P' => 'Р', 'p' => 'р',
        'T' => 'Т', 't' => 'т', 'X' => 'Х', 'x' => 'х', 'Y' => 'У', 'y' => 'у',
    ];

    public static function clean(mixed $value): string
    {
        $text = (string) ($value ?? '');
        $text = \Normalizer::normalize($text, \Normalizer::FORM_KC) ?: $text;
        $text = preg_replace('/[\x{200B}-\x{200D}\x{2060}\x{FEFF}]/u', '', $text) ?? $text;
        $text = str_replace("\u{00A0}", ' ', $text);
        $text = preg_replace('/\s+/u', ' ', $text) ?? $text;

        return trim($text);
    }

    public static function normalizeName(mixed $value): string
    {
        $text = self::clean($value);
        $text = preg_replace('/['.self::NON_STANDARD_APOSTROPHES.']/u', "'", $text) ?? $text;

        return strtr($text, self::LATIN_LOOKALIKES);
    }

    /** Case-insensitive comparison key. */
    public static function nameKey(mixed $value): string
    {
        return mb_strtolower(self::normalizeName($value), 'UTF-8');
    }

    public static function normalizeId(mixed $value): string
    {
        return preg_replace('/\s+/u', '', self::clean($value)) ?? '';
    }

    /** Turns common spreadsheet date spellings into DD.MM.YYYY; returns cleaned input otherwise. */
    public static function normalizeDate(mixed $value): string
    {
        $text = ltrim(self::clean($value), "'");
        $text = preg_replace('/^(\d{1,2}[.\/-]\d{1,2})\s+(\d{4})$/', '$1.$2', $text) ?? $text;

        if (preg_match('/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/', $text, $m)) {
            return \sprintf('%02d.%02d.%s', $m[1], $m[2], $m[3]);
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/', $text, $m)) {
            return \sprintf('%02d.%02d.%s', $m[3], $m[2], $m[1]);
        }

        return $text;
    }

    public static function isValidDate(string $text): bool
    {
        if (!preg_match('/^(\d{2})\.(\d{2})\.(\d{4})$/', $text, $m)) {
            return false;
        }

        return checkdate((int) $m[2], (int) $m[1], (int) $m[3]);
    }

    public static function hasNonUkrainianChars(string $text): bool
    {
        return 1 === preg_match("/[^\x{0400}-\x{04FF}'\x{02BC}\s\-]/u", $text);
    }

    public static function hasNonStandardApostrophe(string $text): bool
    {
        return 1 === preg_match('/['.self::NON_STANDARD_APOSTROPHES.']/u', $text);
    }
}
