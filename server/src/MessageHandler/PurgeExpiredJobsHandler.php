<?php

declare(strict_types=1);

namespace App\MessageHandler;

use App\Enum\AuditAction;
use App\Message\PurgeExpiredJobs;
use App\Repository\JobRepository;
use App\Repository\JobRowRepository;
use App\Repository\PairingCodeRepository;
use App\Service\AuditLogger;
use App\Service\FileStorage;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/** Deletes files and rows of jobs past their retention period. Audit events are kept. */
#[AsMessageHandler]
final class PurgeExpiredJobsHandler
{
    public function __construct(
        private readonly JobRepository $jobs,
        private readonly JobRowRepository $rows,
        private readonly PairingCodeRepository $pairingCodes,
        private readonly FileStorage $storage,
        private readonly AuditLogger $audit,
        private readonly EntityManagerInterface $em,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function __invoke(PurgeExpiredJobs $message): void
    {
        $now = new \DateTimeImmutable();
        $purged = 0;

        foreach ($this->jobs->findExpired($now) as $job) {
            $this->storage->deleteJobFiles($job->getId());
            $this->rows->deleteForJob($job);
            $this->audit->log(AuditAction::RetentionPurged, context: ['jobId' => $job->getId()->toRfc4122()]);
            $this->em->remove($job);
            ++$purged;
        }

        $this->pairingCodes->deleteExpired($now);
        $this->em->flush();

        if ($purged > 0) {
            $this->logger->info('Retention purged {count} jobs.', ['count' => $purged]);
        }
    }
}
