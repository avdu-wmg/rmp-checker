<?php

declare(strict_types=1);

namespace App\Rules;

final readonly class DndCandidate
{
    public function __construct(
        public string $cardNumber,
        public string $erdr,
        public bool $hasMatch,
        public bool $iconCard,
        public bool $archived,
    ) {
    }

    /** @param array<string, mixed> $data */
    public static function fromArray(array $data): self
    {
        return new self(
            cardNumber: (string) ($data['cardNumber'] ?? ''),
            erdr: (string) ($data['erdr'] ?? ''),
            hasMatch: (bool) ($data['hasMatch'] ?? false),
            iconCard: (bool) ($data['iconCard'] ?? false),
            archived: (bool) ($data['archived'] ?? $data['rowArchived'] ?? false),
        );
    }
}
