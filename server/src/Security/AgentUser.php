<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\AgentDevice;
use Symfony\Component\Security\Core\User\UserInterface;

/** Security user representing an authenticated browser agent. */
final class AgentUser implements UserInterface
{
    public function __construct(private readonly AgentDevice $agent)
    {
    }

    public function getAgent(): AgentDevice
    {
        return $this->agent;
    }

    public function getRoles(): array
    {
        return ['ROLE_AGENT'];
    }

    public function eraseCredentials(): void
    {
    }

    public function getUserIdentifier(): string
    {
        return 'agent:'.$this->agent->getId()->toRfc4122();
    }
}
