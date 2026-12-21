<?php

declare(strict_types=1);

namespace App\Entity;

use App\Enum\AuditAction;
use App\Repository\AuditEventRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * Append-only audit trail. Never stores personal data from the spreadsheet,
 * only identifiers (job id, row number, agent id).
 */
#[ORM\Entity(repositoryClass: AuditEventRepository::class, readOnly: true)]
#[ORM\Index(columns: ['occurred_at'], name: 'idx_audit_occurred')]
#[ORM\Index(columns: ['actor_id'], name: 'idx_audit_actor')]
class AuditEvent
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\Column]
    private \DateTimeImmutable $occurredAt;

    #[ORM\Column(enumType: AuditAction::class)]
    private AuditAction $action;

    /** Kept as plain ids so events survive user deletion. */
    #[ORM\Column(type: 'uuid', nullable: true)]
    private ?Uuid $actorId;

    #[ORM\Column(length: 180, nullable: true)]
    private ?string $actorEmail;

    #[ORM\Column(type: 'uuid', nullable: true)]
    private ?Uuid $agentId;

    #[ORM\Column(type: 'uuid', nullable: true)]
    private ?Uuid $jobId;

    #[ORM\Column(length: 45, nullable: true)]
    private ?string $ip;

    /** @var array<string, scalar|null> */
    #[ORM\Column(type: Types::JSON)]
    private array $context;

    /** @param array<string, scalar|null> $context */
    public function __construct(
        AuditAction $action,
        ?Uuid $actorId = null,
        ?string $actorEmail = null,
        ?Uuid $agentId = null,
        ?Uuid $jobId = null,
        ?string $ip = null,
        array $context = [],
    ) {
        $this->id = Uuid::v7();
        $this->occurredAt = new \DateTimeImmutable();
        $this->action = $action;
        $this->actorId = $actorId;
        $this->actorEmail = $actorEmail;
        $this->agentId = $agentId;
        $this->jobId = $jobId;
        $this->ip = $ip;
        $this->context = $context;
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getOccurredAt(): \DateTimeImmutable
    {
        return $this->occurredAt;
    }

    public function getAction(): AuditAction
    {
        return $this->action;
    }

    public function getActorId(): ?Uuid
    {
        return $this->actorId;
    }

    public function getActorEmail(): ?string
    {
        return $this->actorEmail;
    }

    public function getAgentId(): ?Uuid
    {
        return $this->agentId;
    }

    public function getJobId(): ?Uuid
    {
        return $this->jobId;
    }

    public function getIp(): ?string
    {
        return $this->ip;
    }

    /** @return array<string, scalar|null> */
    public function getContext(): array
    {
        return $this->context;
    }
}
