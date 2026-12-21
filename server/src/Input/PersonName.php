<?php

declare(strict_types=1);

namespace App\Input;

final readonly class PersonName
{
    public function __construct(
        public string $lastName,
        public string $firstName,
        public string $middleName,
    ) {
    }

    public function isComplete(): bool
    {
        return '' !== $this->lastName && '' !== $this->firstName && '' !== $this->middleName;
    }

    public function full(): string
    {
        return trim(implode(' ', [$this->lastName, $this->firstName, $this->middleName]));
    }

    /** @return array{lastName: string, firstName: string, middleName: string} */
    public function toArray(): array
    {
        return ['lastName' => $this->lastName, 'firstName' => $this->firstName, 'middleName' => $this->middleName];
    }
}
