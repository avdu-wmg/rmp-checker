<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\Job;
use App\Entity\User;
use App\Enum\JobStatus;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<Job>
 */
class JobRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Job::class);
    }

    /** @return list<Job> */
    public function findVisibleTo(User $user, int $limit = 100): array
    {
        $qb = $this->createQueryBuilder('j')
            ->orderBy('j.createdAt', 'DESC')
            ->setMaxResults($limit);

        if (!$user->isAdmin()) {
            $qb->andWhere('j.owner = :owner')->setParameter('owner', $user);
        }

        return $qb->getQuery()->getResult();
    }

    /** @return list<Job> */
    public function findExpired(\DateTimeImmutable $now, int $limit = 100): array
    {
        return $this->createQueryBuilder('j')
            ->andWhere('j.expiresAt < :now')
            ->setParameter('now', $now)
            ->setMaxResults($limit)
            ->getQuery()
            ->getResult();
    }

    public function countActiveForOwner(User $owner): int
    {
        return (int) $this->createQueryBuilder('j')
            ->select('COUNT(j.id)')
            ->andWhere('j.owner = :owner')
            ->andWhere('j.status IN (:statuses)')
            ->setParameter('owner', $owner)
            ->setParameter('statuses', [JobStatus::Queued, JobStatus::Running, JobStatus::Paused])
            ->getQuery()
            ->getSingleScalarResult();
    }
}
