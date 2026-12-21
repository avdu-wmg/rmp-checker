<?php

declare(strict_types=1);

namespace App\Entity;

use App\Enum\UserRole;
use App\Repository\UserRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Scheb\TwoFactorBundle\Model\Totp\TotpConfiguration;
use Scheb\TwoFactorBundle\Model\Totp\TotpConfigurationInterface;
use Scheb\TwoFactorBundle\Model\Totp\TwoFactorInterface;
use Symfony\Bridge\Doctrine\Validator\Constraints\UniqueEntity;
use Symfony\Component\Security\Core\User\PasswordAuthenticatedUserInterface;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Uid\Uuid;
use Symfony\Component\Validator\Constraints as Assert;

#[ORM\Entity(repositoryClass: UserRepository::class)]
#[ORM\Table(name: 'app_user')]
#[UniqueEntity(fields: ['email'])]
class User implements UserInterface, PasswordAuthenticatedUserInterface, TwoFactorInterface
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid', unique: true)]
    private Uuid $id;

    #[ORM\Column(length: 180, unique: true)]
    #[Assert\NotBlank]
    #[Assert\Email]
    private string $email;

    #[ORM\Column(length: 255)]
    #[Assert\NotBlank]
    private string $fullName;

    #[ORM\Column(enumType: UserRole::class)]
    private UserRole $role = UserRole::Operator;

    #[ORM\Column(nullable: true)]
    private ?string $password = null;

    #[ORM\Column(length: 255, nullable: true)]
    private ?string $totpSecret = null;

    #[ORM\Column]
    private bool $enabled = true;

    /** Hash of the one-time token used to set the initial password. */
    #[ORM\Column(length: 128, nullable: true)]
    private ?string $activationTokenHash = null;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $activationExpiresAt = null;

    #[ORM\Column]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(nullable: true)]
    private ?\DateTimeImmutable $lastLoginAt = null;

    /** Delay between rows handed to this user's agents, ms. */
    #[ORM\Column(type: Types::INTEGER)]
    private int $agentDelayMs = 300;

    public function __construct(string $email, string $fullName, UserRole $role = UserRole::Operator)
    {
        $this->id = Uuid::v7();
        $this->email = mb_strtolower(trim($email));
        $this->fullName = trim($fullName);
        $this->role = $role;
        $this->createdAt = new \DateTimeImmutable();
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getEmail(): string
    {
        return $this->email;
    }

    public function getFullName(): string
    {
        return $this->fullName;
    }

    public function setFullName(string $fullName): void
    {
        $this->fullName = trim($fullName);
    }

    public function getUserIdentifier(): string
    {
        if ('' === $this->email) {
            throw new \LogicException('User without email.');
        }

        return $this->email;
    }

    public function getRole(): UserRole
    {
        return $this->role;
    }

    public function setRole(UserRole $role): void
    {
        $this->role = $role;
    }

    public function isAdmin(): bool
    {
        return UserRole::Admin === $this->role;
    }

    public function getRoles(): array
    {
        $roles = ['ROLE_USER', UserRole::Operator->value];
        if ($this->isAdmin()) {
            $roles[] = UserRole::Admin->value;
        }

        return array_values(array_unique($roles));
    }

    public function getPassword(): ?string
    {
        return $this->password;
    }

    public function setPassword(string $hashedPassword): void
    {
        $this->password = $hashedPassword;
        $this->activationTokenHash = null;
        $this->activationExpiresAt = null;
    }

    public function eraseCredentials(): void
    {
    }

    public function isEnabled(): bool
    {
        return $this->enabled;
    }

    public function setEnabled(bool $enabled): void
    {
        $this->enabled = $enabled;
    }

    public function issueActivationToken(string $tokenHash, \DateTimeImmutable $expiresAt): void
    {
        $this->activationTokenHash = $tokenHash;
        $this->activationExpiresAt = $expiresAt;
    }

    public function isActivationTokenValid(string $tokenHash, \DateTimeImmutable $now): bool
    {
        return null !== $this->activationTokenHash
            && hash_equals($this->activationTokenHash, $tokenHash)
            && null !== $this->activationExpiresAt
            && $this->activationExpiresAt > $now;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getLastLoginAt(): ?\DateTimeImmutable
    {
        return $this->lastLoginAt;
    }

    public function markLoggedIn(\DateTimeImmutable $at): void
    {
        $this->lastLoginAt = $at;
    }

    public function getAgentDelayMs(): int
    {
        return $this->agentDelayMs;
    }

    public function setAgentDelayMs(int $agentDelayMs): void
    {
        $this->agentDelayMs = max(0, min(10_000, $agentDelayMs));
    }

    public function isTotpAuthenticationEnabled(): bool
    {
        return null !== $this->totpSecret;
    }

    public function getTotpAuthenticationUsername(): string
    {
        return $this->email;
    }

    public function getTotpAuthenticationConfiguration(): ?TotpConfigurationInterface
    {
        return null === $this->totpSecret
            ? null
            : new TotpConfiguration($this->totpSecret, TotpConfiguration::ALGORITHM_SHA1, 30, 6);
    }

    public function setTotpSecret(?string $totpSecret): void
    {
        $this->totpSecret = $totpSecret;
    }
}
