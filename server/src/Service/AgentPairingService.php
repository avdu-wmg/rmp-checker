<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AgentDevice;
use App\Entity\PairingCode;
use App\Entity\User;
use App\Enum\AuditAction;
use App\Repository\PairingCodeRepository;
use Doctrine\ORM\EntityManagerInterface;

final class AgentPairingService
{
    public const int CODE_TTL_SECONDS = 600;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly PairingCodeRepository $codes,
        private readonly TokenGenerator $tokens,
        private readonly AuditLogger $audit,
    ) {
    }

    /** @return array{code: string, expiresAt: \DateTimeImmutable} plain code is shown once */
    public function issueCode(User $user): array
    {
        $code = $this->tokens->pairingCode();
        $expiresAt = new \DateTimeImmutable(\sprintf('+%d seconds', self::CODE_TTL_SECONDS));

        $this->em->persist(new PairingCode($user, $this->tokens->hash($code), $expiresAt));
        $this->em->flush();

        return ['code' => $code, 'expiresAt' => $expiresAt];
    }

    /** @return array{agent: AgentDevice, token: string}|null */
    public function pair(string $code, string $deviceName): ?array
    {
        $now = new \DateTimeImmutable();
        $pairing = $this->codes->findByCodeHash($this->tokens->hash($code));

        if (null === $pairing || !$pairing->isUsable($now) || !$pairing->getOwner()->isEnabled()) {
            return null;
        }

        $pairing->consume($now);
        $token = $this->tokens->secret();
        $agent = new AgentDevice($pairing->getOwner(), $deviceName, $this->tokens->hashToken($token));

        $this->em->persist($agent);
        $this->audit->log(AuditAction::AgentPaired, agent: $agent, context: ['device' => $agent->getName()]);
        $this->em->flush();

        return ['agent' => $agent, 'token' => $token];
    }

    public function revoke(AgentDevice $agent, User $by): void
    {
        $agent->revoke(new \DateTimeImmutable());
        $this->audit->log(AuditAction::AgentRevoked, actor: $by, agent: $agent);
        $this->em->flush();
    }

    /** The agent gives up its own token (unpaired from the extension). */
    public function revokeSelf(AgentDevice $agent): void
    {
        if ($agent->isRevoked()) {
            return;
        }

        $agent->revoke(new \DateTimeImmutable());
        $this->audit->log(AuditAction::AgentRevoked, agent: $agent, context: ['by' => 'agent']);
        $this->em->flush();
    }
}
