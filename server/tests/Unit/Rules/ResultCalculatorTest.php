<?php

declare(strict_types=1);

namespace App\Tests\Unit\Rules;

use App\Rules\AgentFacts;
use App\Rules\ResultCalculator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ResultCalculatorTest extends TestCase
{
    private const array MISSING = ['lastName' => 'ТЕСТОВИЙ', 'firstName' => 'ІВАН', 'middleName' => 'ПЕТРОВИЧ', 'birthday' => '01.02.1980'];
    private const array OWNER = ['lastName' => 'ТЕСТОВА', 'firstName' => 'МАРІЯ', 'middleName' => 'ІВАНІВНА'];

    private ResultCalculator $calculator;

    protected function setUp(): void
    {
        $this->calculator = new ResultCalculator();
    }

    public function testEvgExactMatchGivesQuestionnaireYesWithoutRegisterNote(): void
    {
        $out = $this->calc(['evg' => ['status' => 'ok', 'exactMatchFound' => true]]);

        self::assertSame('Так', $out['Q']);
        self::assertArrayNotHasKey('N', $out);
    }

    public function testQuestionnaireInRegisterAddsNote(): void
    {
        $out = $this->calc([
            'evg' => ['status' => 'ok', 'exactMatchFound' => false],
            'missingRegister' => ['status' => 'ok', 'recordFound' => true, 'questionnaireFound' => true],
        ]);

        self::assertSame('Так', $out['Q']);
        self::assertSame('Анкета знайдена в РЗ', $out['N']);
    }

    public function testRelativesGiveYesSilently(): void
    {
        $out = $this->calc([
            'evg' => ['status' => 'ok', 'exactMatchFound' => false],
            'missingRegister' => ['status' => 'ok', 'recordFound' => true, 'questionnaireFound' => false, 'relativesCount' => 2],
        ]);

        self::assertSame('Так', $out['Q']);
        self::assertArrayNotHasKey('N', $out);
    }

    public function testNothingFoundGivesNo(): void
    {
        $out = $this->calc([
            'evg' => ['status' => 'ok', 'exactMatchFound' => false],
            'missingRegister' => ['status' => 'ok', 'recordFound' => false],
            'dndekc' => ['status' => 'ok', 'candidates' => []],
        ]);

        self::assertSame(['Q' => 'Ні', 'K' => 'Ні', 'L' => 'Ні', 'R' => '', 'S' => '', 'T' => 'Ні'], $out);
    }

    /** @param list<array<string, mixed>> $candidates */
    #[DataProvider('attachmentCases')]
    public function testAttachmentStatus(array $candidates, string $expected): void
    {
        $out = $this->calc(['dndekc' => ['status' => 'ok', 'candidates' => $candidates]]);

        self::assertSame($expected, $out['T']);
    }

    /** @return iterable<string, array{list<array<string, mixed>>, string}> */
    public static function attachmentCases(): iterable
    {
        yield 'one attached' => [[['cardNumber' => '1', 'erdr' => 'A', 'iconCard' => true]], 'Так'];
        yield 'one not attached' => [[['cardNumber' => '1', 'erdr' => 'A', 'iconCard' => false]], 'Ні'];
        yield 'one archived' => [[['cardNumber' => '1', 'erdr' => 'A', 'iconCard' => true, 'archived' => true]], 'Архівний'];
        yield 'several' => [[['cardNumber' => '1', 'erdr' => 'A'], ['cardNumber' => '2', 'erdr' => 'B']], 'Потребує перевірки'];
    }

    public function testCardAndErdrNumbersAreUniqueAndKpFirst(): void
    {
        $out = $this->calc(['dndekc' => ['status' => 'ok', 'candidates' => [
            ['cardNumber' => 'АЦК-1', 'erdr' => '111', 'hasMatch' => false],
            ['cardNumber' => 'АЦК-2', 'erdr' => '222', 'hasMatch' => true],
            ['cardNumber' => 'АЦК-2', 'erdr' => '222'],
        ]]], kp: ' 222 ');

        self::assertSame('АЦК-2, АЦК-1', $out['R']);
        self::assertSame('222, 111', $out['S']);
        self::assertSame('Так', $out['K']);
        self::assertSame('Так', $out['L']);
    }

    public function testHttpErrorsAndMissingDataNotes(): void
    {
        $out = $this->calculator->calculate(
            ['kp' => '', 'missing' => self::MISSING, 'owner' => null],
            ['missing' => ['Дата виправлена: 1.2.1980 → 01.02.1980'], 'owner' => []],
            AgentFacts::fromArray([
                'evg' => ['status' => 'http_error', 'httpStatus' => 500],
                'missingRegister' => ['status' => 'http_error', 'httpStatus' => 502],
            ]),
        );

        self::assertSame(
            'Дата виправлена: 1.2.1980 → 01.02.1980; ЄВГ HTTP 500; Реєстр зниклих HTTP 502; ДНДЕКЦ: відсутні дані у H–J',
            $out['N'],
        );
    }

    /**
     * @param array<string, mixed> $facts
     *
     * @return array<string, string>
     */
    private function calc(array $facts, string $kp = ''): array
    {
        return $this->calculator->calculate(
            ['kp' => $kp, 'missing' => self::MISSING, 'owner' => self::OWNER],
            ['missing' => [], 'owner' => []],
            AgentFacts::fromArray($facts),
        );
    }
}
