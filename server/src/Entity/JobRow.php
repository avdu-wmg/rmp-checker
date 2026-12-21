<?php

declare(strict_types=1);

namespace App\Entity;

use App\Enum\RowStatus;
use App\Repository\JobRowRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * One spreadsheet row. Input is the normalized row data, facts are what the
 * agent observed in the registry, output are the computed column values.
 */
#[ORM\Entity(repositoryClass: JobRowRepository::class)]
#[ORM\UniqueConstraint(name: 'uniq_job_row_number', columns: ['job_id', 'row_number'])]
#[ORM\Index(columns: ['job_id', 'status'], name: 'idx_job_row_status')]
class JobRow
{
    public const int MAX_ATTEMPTS = 3;

    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Job $job;

    #[ORM\Column]
    private int $rowNumber;

    /** @var array<string, mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $input;

    /** @var array{missing?: list<string>, owner?: list<string>} validation notes produced at import time */
    #[ORM\Column(type: Types::JSON)]
    private array $inputNotes = [];

    #[ORM\Column(enumType: RowStatus::class)]
    private RowStatus $status = RowStatus::Pending;

    #[ORM\Column]
    private int $attempts = 0;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
    private ?AgentDevice $leasedBy = null;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $leaseUntil = null;

    /** @var array<string, mixed>|null */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $facts = null;

    /** @var array<string, string>|null Column letter => value */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $output = null;

    #[ORM\Column(length: 500, nullable: true)]
    private ?string $lastError = null;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $processedAt = null;

    /**
     * @param array<string, mixed>                                $input
     * @param array{missing?: list<string>, owner?: list<string>} $inputNotes
     */
    public function __construct(Job $job, int $rowNumber, array $input, array $inputNotes = [])
    {
        $this->id = Uuid::v7();
        $this->job = $job;
        $this->rowNumber = $rowNumber;
        $this->input = $input;
        $this->inputNotes = $inputNotes;
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getJob(): Job
    {
        return $this->job;
    }

    public function getRowNumber(): int
    {
        return $this->rowNumber;
    }

    /** @return array<string, mixed> */
    public function getInput(): array
    {
        return $this->input;
    }

    /** @return array{missing?: list<string>, owner?: list<string>} */
    public function getInputNotes(): array
    {
        return $this->inputNotes;
    }

    public function getStatus(): RowStatus
    {
        return $this->status;
    }

    public function getAttempts(): int
    {
        return $this->attempts;
    }

    public function getLeasedBy(): ?AgentDevice
    {
        return $this->leasedBy;
    }

    public function getLeaseUntil(): ?\DateTimeImmutable
    {
        return $this->leaseUntil;
    }

    public function lease(AgentDevice $agent, \DateTimeImmutable $until): void
    {
        $this->status = RowStatus::Leased;
        $this->leasedBy = $agent;
        $this->leaseUntil = $until;
        ++$this->attempts;
    }

    public function extendLease(\DateTimeImmutable $until): void
    {
        $this->leaseUntil = $until;
    }

    public function isLeasedBy(AgentDevice $agent, \DateTimeImmutable $now): bool
    {
        return RowStatus::Leased === $this->status
            && $this->leasedBy?->getId()->equals($agent->getId())
            && null !== $this->leaseUntil
            && $this->leaseUntil > $now;
    }

    /**
     * @param array<string, mixed>  $facts
     * @param array<string, string> $output
     */
    public function complete(array $facts, array $output, \DateTimeImmutable $at): void
    {
        $this->facts = $facts;
        $this->output = $output;
        $this->status = RowStatus::Done;
        $this->leasedBy = null;
        $this->leaseUntil = null;
        $this->lastError = null;
        $this->processedAt = $at;
    }

    public function release(string $error): void
    {
        $this->lastError = mb_substr($error, 0, 500);
        $this->leasedBy = null;
        $this->leaseUntil = null;
        $this->status = $this->attempts >= self::MAX_ATTEMPTS ? RowStatus::Failed : RowStatus::Pending;
    }

    /** Puts the row back without counting the attempt (e.g. job paused for re-login). */
    public function requeue(): void
    {
        $this->attempts = max(0, $this->attempts - 1);
        $this->leasedBy = null;
        $this->leaseUntil = null;
        $this->status = RowStatus::Pending;
    }

    /** @return array<string, mixed>|null */
    public function getFacts(): ?array
    {
        return $this->facts;
    }

    /** @return array<string, string>|null */
    public function getOutput(): ?array
    {
        return $this->output;
    }

    public function getLastError(): ?string
    {
        return $this->lastError;
    }

    public function getProcessedAt(): ?\DateTimeImmutable
    {
        return $this->processedAt;
    }

    public function displayName(): string
    {
        $missing = $this->input['missing'] ?? null;
        $owner = $this->input['owner'] ?? null;
        $person = \is_array($missing) ? $missing : (\is_array($owner) ? $owner : []);

        $name = trim(implode(' ', array_filter([
            $person['lastName'] ?? '',
            $person['firstName'] ?? '',
            $person['middleName'] ?? '',
        ])));

        return '' === $name ? 'Без ПІБ' : $name;
    }
}
