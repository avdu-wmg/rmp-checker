<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\PairingCode;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<PairingCode>
 */
class PairingCodeRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, PairingCode::class);
    }

    public function findByCodeHash(string $codeHash): ?PairingCode
    {
        return $this->findOneBy(['codeHash' => $codeHash]);
    }

    public function deleteExpired(\DateTimeImmutable $now): int
    {
        return $this->createQueryBuilder('p')
            ->delete()
            ->andWhere('p.expiresAt < :now')
            ->setParameter('now', $now)
            ->getQuery()
            ->execute();
    }
}
