<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\AgentDevice;
use App\Entity\Job;
use App\Entity\JobRow;
use App\Enum\JobStatus;
use App\Enum\RowStatus;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<JobRow>
 */
class JobRowRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, JobRow::class);
    }

    /**
     * Locks and returns the next claimable row for the agent's owner.
     *
     * Rows are claimable when pending, or leased with an expired lease
     * (the browser was closed mid-row). FOR UPDATE SKIP LOCKED lets several
     * agents of the same user claim concurrently without double-processing.
     * Must be called inside a transaction.
     */
    public function lockNextClaimable(AgentDevice $agent, \DateTimeImmutable $now): ?JobRow
    {
        $sql = <<<'SQL'
            SELECT r.id
              FROM job_row r
              JOIN job j ON j.id = r.job_id
             WHERE j.owner_id = :owner
               AND j.status IN (:queued, :running)
               AND (
                     r.status = :pending
                  OR (r.status = :leased AND r.lease_until < :now)
               )
             ORDER BY j.created_at ASC, r.row_number ASC
             LIMIT 1
             FOR UPDATE OF r SKIP LOCKED
            SQL;

        $id = $this->getEntityManager()->getConnection()->fetchOne($sql, [
            'owner' => $agent->getOwner()->getId()->toRfc4122(),
            'queued' => JobStatus::Queued->value,
            'running' => JobStatus::Running->value,
            'pending' => RowStatus::Pending->value,
            'leased' => RowStatus::Leased->value,
            'now' => $now->format('Y-m-d H:i:s'),
        ]);

        return false === $id ? null : $this->find($id);
    }

    /** @return array{done: int, failed: int} */
    public function countFinished(Job $job): array
    {
        $rows = $this->createQueryBuilder('r')
            ->select('r.status AS status, COUNT(r.id) AS cnt')
            ->andWhere('r.job = :job')
            ->andWhere('r.status IN (:statuses)')
            ->setParameter('job', $job)
            ->setParameter('statuses', [RowStatus::Done, RowStatus::Failed])
            ->groupBy('r.status')
            ->getQuery()
            ->getArrayResult();

        $result = ['done' => 0, 'failed' => 0];
        foreach ($rows as $row) {
            $status = $row['status'] instanceof RowStatus ? $row['status'] : RowStatus::from($row['status']);
            $result[RowStatus::Done === $status ? 'done' : 'failed'] = (int) $row['cnt'];
        }

        return $result;
    }

    /** @return iterable<JobRow> */
    public function iterateForJob(Job $job): iterable
    {
        return $this->createQueryBuilder('r')
            ->andWhere('r.job = :job')
            ->setParameter('job', $job)
            ->orderBy('r.rowNumber', 'ASC')
            ->getQuery()
            ->toIterable();
    }

    /** @return list<JobRow> */
    public function findRecentlyProcessed(Job $job, int $limit = 200): array
    {
        return $this->createQueryBuilder('r')
            ->andWhere('r.job = :job')
            ->andWhere('r.status IN (:statuses)')
            ->setParameter('job', $job)
            ->setParameter('statuses', [RowStatus::Done, RowStatus::Failed])
            ->orderBy('r.rowNumber', 'ASC')
            ->setMaxResults($limit)
            ->getQuery()
            ->getResult();
    }

    /** Returns leased rows of a job back to the queue (pause / stop). */
    public function requeueLeased(Job $job): int
    {
        return $this->createQueryBuilder('r')
            ->update()
            ->set('r.status', ':pending')
            ->set('r.leasedBy', 'NULL')
            ->set('r.leaseUntil', 'NULL')
            ->andWhere('r.job = :job')
            ->andWhere('r.status = :leased')
            ->setParameter('pending', RowStatus::Pending)
            ->setParameter('leased', RowStatus::Leased)
            ->setParameter('job', $job)
            ->getQuery()
            ->execute();
    }

    public function deleteForJob(Job $job): int
    {
        return $this->createQueryBuilder('r')
            ->delete()
            ->andWhere('r.job = :job')
            ->setParameter('job', $job)
            ->getQuery()
            ->execute();
    }
}
