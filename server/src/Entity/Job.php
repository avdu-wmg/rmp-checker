<?php

declare(strict_types=1);

namespace App\Entity;

use App\Enum\JobStatus;
use App\Repository\JobRepository;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** One uploaded spreadsheet and its processing state. */
#[ORM\Entity(repositoryClass: JobRepository::class)]
#[ORM\Index(columns: ['owner_id', 'status'], name: 'idx_job_owner_status')]
class Job
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private User $owner;

    #[ORM\Column(length: 255)]
    private string $originalFileName;

    /** Storage key of the uploaded XLSX. */
    #[ORM\Column(length: 255)]
    private string $inputStorageKey;

    #[ORM\Column(length: 255, nullable: true)]
    private ?string $resultStorageKey = null;

    #[ORM\Column]
    private int $fileSize;

    #[ORM\Column(length: 64)]
    private string $fileSha256;

    #[ORM\Column]
    private int $startRow = 3;

    #[ORM\Column(enumType: JobStatus::class)]
    private JobStatus $status = JobStatus::Importing;

    #[ORM\Column(length: 500, nullable: true)]
    private ?string $statusMessage = null;

    #[ORM\Column]
    private int $totalRows = 0;

    #[ORM\Column]
    private int $doneRows = 0;

    #[ORM\Column]
    private int $failedRows = 0;

    /** Accumulated active processing time, excluding pauses. */
    #[ORM\Column]
    private int $elapsedSeconds = 0;

    #[ORM\Column]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $startedAt = null;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $finishedAt = null;

    /** After this moment files and rows are purged by the retention job. */
    #[ORM\Column]
    private \DateTimeImmutable $expiresAt;

    public function __construct(
        User $owner,
        string $originalFileName,
        string $inputStorageKey,
        int $fileSize,
        string $fileSha256,
        int $startRow,
        \DateTimeImmutable $expiresAt,
    ) {
        $this->id = Uuid::v7();
        $this->owner = $owner;
        $this->originalFileName = $originalFileName;
        $this->inputStorageKey = $inputStorageKey;
        $this->fileSize = $fileSize;
        $this->fileSha256 = $fileSha256;
        $this->startRow = max(1, $startRow);
        $this->createdAt = new \DateTimeImmutable();
        $this->expiresAt = $expiresAt;
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getOwner(): User
    {
        return $this->owner;
    }

    public function getOriginalFileName(): string
    {
        return $this->originalFileName;
    }

    public function getInputStorageKey(): string
    {
        return $this->inputStorageKey;
    }

    public function getResultStorageKey(): ?string
    {
        return $this->resultStorageKey;
    }

    public function setResultStorageKey(?string $key): void
    {
        $this->resultStorageKey = $key;
    }

    public function getFileSize(): int
    {
        return $this->fileSize;
    }

    public function getFileSha256(): string
    {
        return $this->fileSha256;
    }

    public function getStartRow(): int
    {
        return $this->startRow;
    }

    public function getStatus(): JobStatus
    {
        return $this->status;
    }

    public function getStatusMessage(): ?string
    {
        return $this->statusMessage;
    }

    public function transitionTo(JobStatus $status, ?string $message = null): void
    {
        $now = new \DateTimeImmutable();

        if (JobStatus::Running === $status && null === $this->startedAt) {
            $this->startedAt = $now;
        }
        if ($status->isTerminal()) {
            $this->finishedAt = $now;
        }

        $this->status = $status;
        $this->statusMessage = null === $message ? null : mb_substr($message, 0, 500);
    }

    public function getTotalRows(): int
    {
        return $this->totalRows;
    }

    public function setTotalRows(int $totalRows): void
    {
        $this->totalRows = $totalRows;
    }

    public function getDoneRows(): int
    {
        return $this->doneRows;
    }

    public function getFailedRows(): int
    {
        return $this->failedRows;
    }

    public function updateCounters(int $done, int $failed): void
    {
        $this->doneRows = $done;
        $this->failedRows = $failed;
    }

    public function getProcessedRows(): int
    {
        return $this->doneRows + $this->failedRows;
    }

    public function getProgressPercent(): int
    {
        return 0 === $this->totalRows ? 0 : (int) floor($this->getProcessedRows() * 100 / $this->totalRows);
    }

    public function isFullyProcessed(): bool
    {
        return $this->totalRows > 0 && $this->getProcessedRows() >= $this->totalRows;
    }

    public function getElapsedSeconds(): int
    {
        return $this->elapsedSeconds;
    }

    public function addElapsedSeconds(int $seconds): void
    {
        $this->elapsedSeconds += max(0, $seconds);
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getStartedAt(): ?\DateTimeImmutable
    {
        return $this->startedAt;
    }

    public function getFinishedAt(): ?\DateTimeImmutable
    {
        return $this->finishedAt;
    }

    public function getExpiresAt(): \DateTimeImmutable
    {
        return $this->expiresAt;
    }

    public function resultFileName(): string
    {
        $base = preg_replace('/\.xlsx$/i', '', $this->originalFileName) ?? 'result';
        $at = ($this->finishedAt ?? new \DateTimeImmutable())->format('d_m_Y H-i');

        return \sprintf('%s %s.xlsx', $base, $at);
    }
}
