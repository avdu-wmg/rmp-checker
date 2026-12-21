<?php

declare(strict_types=1);

namespace App\Rules;

/**
 * What the browser agent observed in the registry for one row.
 * Deliberately contains facts only; all business decisions live in ResultCalculator.
 * Shape is documented in docs/agent-api.md.
 */
final readonly class AgentFacts
{
    /**
     * @param list<DndCandidate> $dndCandidates
     */
    public function __construct(
        public SourceStatus $evgStatus,
        public ?int $evgHttpStatus,
        public bool $evgExactMatch,
        public SourceStatus $registerStatus,
        public ?int $registerHttpStatus,
        public bool $registerRecordFound,
        public bool $questionnaireFound,
        public int $relativesCount,
        public SourceStatus $dndStatus,
        public ?int $dndHttpStatus,
        public array $dndCandidates,
    ) {
    }

    /** @param array<string, mixed> $facts */
    public static function fromArray(array $facts): self
    {
        $evg = \is_array($facts['evg'] ?? null) ? $facts['evg'] : [];
        $register = \is_array($facts['missingRegister'] ?? null) ? $facts['missingRegister'] : [];
        $dnd = \is_array($facts['dndekc'] ?? null) ? $facts['dndekc'] : [];

        $candidates = [];
        foreach (\is_array($dnd['candidates'] ?? null) ? $dnd['candidates'] : [] as $candidate) {
            if (\is_array($candidate)) {
                $candidates[] = DndCandidate::fromArray($candidate);
            }
        }

        return new self(
            evgStatus: self::status($evg),
            evgHttpStatus: self::httpStatus($evg),
            evgExactMatch: (bool) ($evg['exactMatchFound'] ?? false),
            registerStatus: self::status($register),
            registerHttpStatus: self::httpStatus($register),
            registerRecordFound: (bool) ($register['recordFound'] ?? false),
            questionnaireFound: (bool) ($register['questionnaireFound'] ?? false),
            relativesCount: max(0, (int) ($register['relativesCount'] ?? 0)),
            dndStatus: self::status($dnd),
            dndHttpStatus: self::httpStatus($dnd),
            dndCandidates: $candidates,
        );
    }

    /** @param array<string, mixed> $source */
    private static function status(array $source): SourceStatus
    {
        return SourceStatus::tryFrom((string) ($source['status'] ?? '')) ?? SourceStatus::Skipped;
    }

    /** @param array<string, mixed> $source */
    private static function httpStatus(array $source): ?int
    {
        return isset($source['httpStatus']) ? (int) $source['httpStatus'] : null;
    }
}
