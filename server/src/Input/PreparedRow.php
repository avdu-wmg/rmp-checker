<?php

declare(strict_types=1);

namespace App\Input;

/**
 * Row as it is stored and handed to agents.
 */
final readonly class PreparedRow
{
    /**
     * @param array{kp: string, missing: array{lastName: string, firstName: string, middleName: string, birthday: string}|null, owner: array{lastName: string, firstName: string, middleName: string}|null} $input
     * @param array{missing: list<string>, owner: list<string>}                                                                                                                                             $notes
     */
    public function __construct(
        public int $rowNumber,
        public array $input,
        public array $notes,
    ) {
    }
}
