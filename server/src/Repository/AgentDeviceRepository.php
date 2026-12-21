<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\AgentDevice;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<AgentDevice>
 */
class AgentDeviceRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, AgentDevice::class);
    }

    public function findActiveByTokenHash(string $tokenHash): ?AgentDevice
    {
        return $this->createQueryBuilder('a')
            ->andWhere('a.tokenHash = :hash')
            ->andWhere('a.revokedAt IS NULL')
            ->setParameter('hash', $tokenHash)
            ->getQuery()
            ->getOneOrNullResult();
    }

    /** @return list<AgentDevice> */
    public function findForOwner(\App\Entity\User $owner): array
    {
        return $this->createQueryBuilder('a')
            ->andWhere('a.owner = :owner')
            ->andWhere('a.revokedAt IS NULL')
            ->setParameter('owner', $owner)
            ->orderBy('a.pairedAt', 'DESC')
            ->getQuery()
            ->getResult();
    }
}
