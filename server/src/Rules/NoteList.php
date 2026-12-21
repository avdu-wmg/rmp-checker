<?php

declare(strict_types=1);

namespace App\Rules;

/** Ordered, de-duplicated list of notes for column N. */
final class NoteList
{
    /** @var list<string> */
    private array $notes = [];

    public function add(string $note): void
    {
        $note = trim($note);
        if ('' !== $note && !\in_array($note, $this->notes, true)) {
            $this->notes[] = $note;
        }
    }

    /** @param iterable<string> $notes */
    public function addAll(iterable $notes): void
    {
        foreach ($notes as $note) {
            $this->add($note);
        }
    }

    public function addHttpError(string $source, SourceStatus $status, ?int $httpStatus): void
    {
        if (SourceStatus::HttpError === $status) {
            $this->add(\sprintf('%s HTTP %s', $source, $httpStatus ?? '?'));
        }
    }

    public function isEmpty(): bool
    {
        return [] === $this->notes;
    }

    public function join(): string
    {
        return implode('; ', $this->notes);
    }
}
