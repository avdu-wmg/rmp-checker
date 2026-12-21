<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\AgentDeviceRepository;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * A browser agent (Chrome extension instance) paired to a user.
 * Only the SHA-256 hash of the bearer token is stored.
 */
#[ORM\Entity(repositoryClass: AgentDeviceRepository::class)]
#[ORM\Index(columns: ['token_hash'], name: 'idx_agent_token')]
class AgentDevice
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $owner;

    #[ORM\Column(length: 120)]
    private string $name;

    #[ORM\Column(length: 64, unique: true)]
    private string $tokenHash;

    #[ORM\Column]
    private \DateTimeImmutable $pairedAt;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $lastSeenAt = null;

    #[ORM\Column(length: 32, nullable: true)]
    private ?string $lastVersion = null;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $revokedAt = null;

    public function __construct(User $owner, string $name, string $tokenHash)
    {
        $this->id = Uuid::v7();
        $this->owner = $owner;
        $this->name = mb_substr(trim($name) ?: 'Chrome', 0, 120);
        $this->tokenHash = $tokenHash;
        $this->pairedAt = new \DateTimeImmutable();
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getOwner(): User
    {
        return $this->owner;
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getPairedAt(): \DateTimeImmutable
    {
        return $this->pairedAt;
    }

    public function getLastSeenAt(): ?\DateTimeImmutable
    {
        return $this->lastSeenAt;
    }

    public function getLastVersion(): ?string
    {
        return $this->lastVersion;
    }

    public function touch(\DateTimeImmutable $at, ?string $version): void
    {
        $this->lastSeenAt = $at;
        if (null !== $version && '' !== $version) {
            $this->lastVersion = mb_substr($version, 0, 32);
        }
    }

    public function isRevoked(): bool
    {
        return null !== $this->revokedAt;
    }

    public function revoke(\DateTimeImmutable $at): void
    {
        $this->revokedAt ??= $at;
    }

    public function isOnline(\DateTimeImmutable $now): bool
    {
        return null !== $this->lastSeenAt && $now->getTimestamp() - $this->lastSeenAt->getTimestamp() < 60;
    }
}
