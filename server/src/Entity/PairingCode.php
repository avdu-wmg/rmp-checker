<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\PairingCodeRepository;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** Short-lived one-time code shown in the web UI and typed into the extension. */
#[ORM\Entity(repositoryClass: PairingCodeRepository::class)]
class PairingCode
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $owner;

    #[ORM\Column(length: 64, unique: true)]
    private string $codeHash;

    #[ORM\Column]
    private \DateTimeImmutable $expiresAt;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $usedAt = null;

    public function __construct(User $owner, string $codeHash, \DateTimeImmutable $expiresAt)
    {
        $this->id = Uuid::v7();
        $this->owner = $owner;
        $this->codeHash = $codeHash;
        $this->expiresAt = $expiresAt;
    }

    public function getOwner(): User
    {
        return $this->owner;
    }

    public function getExpiresAt(): \DateTimeImmutable
    {
        return $this->expiresAt;
    }

    public function isUsable(\DateTimeImmutable $now): bool
    {
        return null === $this->usedAt && $this->expiresAt > $now;
    }

    public function consume(\DateTimeImmutable $now): void
    {
        $this->usedAt = $now;
    }
}
