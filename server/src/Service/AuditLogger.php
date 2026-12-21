<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AgentDevice;
use App\Entity\AuditEvent;
use App\Entity\Job;
use App\Entity\User;
use App\Enum\AuditAction;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\RequestStack;

final class AuditLogger
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly RequestStack $requestStack,
    ) {
    }

    /** @param array<string, scalar|null> $context never put spreadsheet personal data here */
    public function log(
        AuditAction $action,
        ?User $actor = null,
        ?Job $job = null,
        ?AgentDevice $agent = null,
        array $context = [],
    ): void {
        $actor ??= $agent?->getOwner();

        $this->em->persist(new AuditEvent(
            action: $action,
            actorId: $actor?->getId(),
            actorEmail: $actor?->getEmail(),
            agentId: $agent?->getId(),
            jobId: $job?->getId(),
            ip: $this->requestStack->getMainRequest()?->getClientIp(),
            context: $context,
        ));
    }
}
