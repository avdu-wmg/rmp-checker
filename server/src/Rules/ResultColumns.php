<?php

declare(strict_types=1);

namespace App\Rules;

/** Output columns and the cells whose style a new output cell inherits. */
final class ResultColumns
{
    public const string DND_FOUND = 'K';
    public const string DND_MATCH = 'L';
    public const string NOTES = 'N';
    public const string QUESTIONNAIRE = 'Q';
    public const string CARD_NUMBERS = 'R';
    public const string ERDR_NUMBERS = 'S';
    public const string ATTACHMENT = 'T';

    public const array HEADERS = [
        'Q' => ['Анкета ЄВГ', ['P1']],
        'R' => ['Номер АЦК', ['Q1', 'P1']],
        'S' => ['Номер кримінального провадження', ['R1', 'P1']],
        'T' => ['Приєднання АЦК', ['S1', 'P1']],
    ];

    /** @return list<string> */
    public static function styleFallbacks(string $column, int $row): array
    {
        return match ($column) {
            'K' => ["K{$row}", "J{$row}"],
            'L' => ["L{$row}", "K{$row}"],
            'N' => ["N{$row}"],
            'Q' => ["P{$row}", "Q{$row}"],
            'R' => ["R{$row}", "P{$row}"],
            'S' => ["S{$row}", "R{$row}", "P{$row}"],
            'T' => ["T{$row}", "S{$row}", "P{$row}"],
            default => [],
        };
    }
}
