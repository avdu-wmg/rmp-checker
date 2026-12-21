<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\AuditEvent;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<AuditEvent>
 */
class AuditEventRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, AuditEvent::class);
    }

    /** @return list<AuditEvent> */
    public function findLatest(int $limit = 200, ?\Symfony\Component\Uid\Uuid $jobId = null): array
    {
        $qb = $this->createQueryBuilder('e')->orderBy('e.occurredAt', 'DESC')->setMaxResults($limit);
        if (null !== $jobId) {
            $qb->andWhere('e.jobId = :job')->setParameter('job', $jobId, 'uuid');
        }

        return $qb->getQuery()->getResult();
    }
}
