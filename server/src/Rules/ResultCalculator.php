<?php

declare(strict_types=1);

namespace App\Rules;

use App\Input\TextNormalizer;

/**
 * Business rules that turn registry facts into spreadsheet values.
 * Behaviour matches legacy extension 4.3.16 (see legacy/extension-v4.3.16/README.txt).
 */
final class ResultCalculator
{
    public const string YES = 'Так';
    public const string NO = 'Ні';
    public const string NEEDS_REVIEW = 'Потребує перевірки';
    public const string ARCHIVED = 'Архівний';

    public const string NOTE_QUESTIONNAIRE_IN_REGISTER = 'Анкета знайдена в РЗ';
    public const string NOTE_NO_MISSING_DATA = 'ЄВГ/Реєстр зниклих: відсутні дані у C–F';
    public const string NOTE_NO_OWNER_DATA = 'ДНДЕКЦ: відсутні дані у H–J';

    /**
     * @param array{kp?: string, missing?: array<string, string>|null, owner?: array<string, string>|null} $input
     * @param array{missing?: list<string>, owner?: list<string>}                                          $inputNotes
     *
     * @return array<string, string> column letter => value
     */
    public function calculate(array $input, array $inputNotes, AgentFacts $facts): array
    {
        $notes = new NoteList();
        $hasMissing = \is_array($input['missing'] ?? null);
        $hasOwner = \is_array($input['owner'] ?? null);

        // --- Q: ЄВГ → Реєстр зниклих (АНКЕТА_) → Родичі ---
        $questionnaire = false;
        if ($hasMissing) {
            $notes->addAll($inputNotes['missing'] ?? []);
            $notes->addHttpError('ЄВГ', $facts->evgStatus, $facts->evgHttpStatus);

            if ($facts->evgExactMatch) {
                $questionnaire = true;
            } else {
                $notes->addHttpError('Реєстр зниклих', $facts->registerStatus, $facts->registerHttpStatus);

                if ($facts->questionnaireFound) {
                    $questionnaire = true;
                    $notes->add(self::NOTE_QUESTIONNAIRE_IN_REGISTER);
                } elseif ($facts->relativesCount > 0) {
                    // Positive via relatives: column N intentionally stays silent.
                    $questionnaire = true;
                }
            }
        } else {
            $notes->add(self::NOTE_NO_MISSING_DATA);
        }

        $out = [ResultColumns::QUESTIONNAIRE => $questionnaire ? self::YES : self::NO];

        // --- K, L, R, S, T: ДНДЕКЦ ---
        if ($hasOwner) {
            $notes->addAll($inputNotes['owner'] ?? []);
            $notes->addHttpError('ДНДЕКЦ', $facts->dndStatus, $facts->dndHttpStatus);
        } else {
            $notes->add(self::NOTE_NO_OWNER_DATA);
        }

        $candidates = $hasOwner ? $this->sortByKp($facts->dndCandidates, (string) ($input['kp'] ?? '')) : [];
        $found = [] !== $candidates;

        $out[ResultColumns::DND_FOUND] = $found ? self::YES : self::NO;
        $out[ResultColumns::DND_MATCH] = $found && $this->any($candidates, static fn (DndCandidate $c) => $c->hasMatch)
            ? self::YES
            : self::NO;
        $out[ResultColumns::CARD_NUMBERS] = $this->uniqueJoined(array_map(static fn (DndCandidate $c) => $c->cardNumber, $candidates));
        $out[ResultColumns::ERDR_NUMBERS] = $this->uniqueJoined(array_map(static fn (DndCandidate $c) => $c->erdr, $candidates));
        $out[ResultColumns::ATTACHMENT] = $this->attachmentStatus($candidates);

        if (!$notes->isEmpty()) {
            $out[ResultColumns::NOTES] = $notes->join();
        }

        return $out;
    }

    /** @param list<DndCandidate> $candidates */
    public function attachmentStatus(array $candidates): string
    {
        return match (true) {
            [] === $candidates => self::NO,
            \count($candidates) > 1 => self::NEEDS_REVIEW,
            $this->any($candidates, static fn (DndCandidate $c) => $c->archived) => self::ARCHIVED,
            $this->any($candidates, static fn (DndCandidate $c) => $c->iconCard) => self::YES,
            default => self::NO,
        };
    }

    /**
     * Candidate whose ЄРДР number equals column B goes first; order is otherwise kept.
     *
     * @param list<DndCandidate> $candidates
     *
     * @return list<DndCandidate>
     */
    private function sortByKp(array $candidates, string $kp): array
    {
        $expected = TextNormalizer::normalizeId($kp);
        if ('' === $expected) {
            return $candidates;
        }

        $first = [];
        $rest = [];
        foreach ($candidates as $candidate) {
            if (TextNormalizer::normalizeId($candidate->erdr) === $expected) {
                $first[] = $candidate;
            } else {
                $rest[] = $candidate;
            }
        }

        return [...$first, ...$rest];
    }

    /** @param list<string> $values */
    private function uniqueJoined(array $values): string
    {
        $seen = [];
        $result = [];
        foreach ($values as $value) {
            $text = TextNormalizer::clean($value);
            $key = TextNormalizer::normalizeId($text);
            if ('' === $text || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $result[] = $text;
        }

        return implode(', ', $result);
    }

    /**
     * @param list<DndCandidate>          $candidates
     * @param callable(DndCandidate):bool $predicate
     */
    private function any(array $candidates, callable $predicate): bool
    {
        foreach ($candidates as $candidate) {
            if ($predicate($candidate)) {
                return true;
            }
        }

        return false;
    }
}
