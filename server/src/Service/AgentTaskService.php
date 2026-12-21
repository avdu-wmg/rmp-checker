<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AgentDevice;
use App\Entity\Job;
use App\Entity\JobRow;
use App\Enum\AgentFailureCode;
use App\Enum\AuditAction;
use App\Enum\JobStatus;
use App\Message\BuildJobResult;
use App\Repository\JobRowRepository;
use App\Rules\AgentFacts;
use App\Rules\ResultCalculator;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Messenger\MessageBusInterface;

/**
 * Hands rows to browser agents and records what they found.
 * All registry traffic happens in the agent; this class only moves state.
 */
final class AgentTaskService
{
    public const int LEASE_SECONDS = 120;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly JobRowRepository $rows,
        private readonly ResultCalculator $calculator,
        private readonly AuditLogger $audit,
        private readonly JobProgressPublisher $publisher,
        private readonly MessageBusInterface $bus,
    ) {
    }

    public function claim(AgentDevice $agent): ?JobRow
    {
        $now = new \DateTimeImmutable();

        return $this->em->wrapInTransaction(function () use ($agent, $now): ?JobRow {
            $row = $this->rows->lockNextClaimable($agent, $now);
            if (null === $row) {
                return null;
            }

            $row->lease($agent, $now->modify(\sprintf('+%d seconds', self::LEASE_SECONDS)));

            $job = $row->getJob();
            if (JobStatus::Queued === $job->getStatus()) {
                $job->transitionTo(JobStatus::Running, 'Обробка через агента «'.$agent->getName().'».');
                $this->audit->log(AuditAction::JobStarted, job: $job, agent: $agent);
            }

            return $row;
        });
    }

    public function heartbeat(AgentDevice $agent, JobRow $row): ?\DateTimeImmutable
    {
        $now = new \DateTimeImmutable();
        if (!$row->isLeasedBy($agent, $now)) {
            return null;
        }

        $until = $now->modify(\sprintf('+%d seconds', self::LEASE_SECONDS));
        $row->extendLease($until);
        $this->em->flush();

        return $until;
    }

    /** @param array<string, mixed> $facts */
    public function submitResult(AgentDevice $agent, JobRow $row, array $facts): bool
    {
        $now = new \DateTimeImmutable();
        if (!$row->isLeasedBy($agent, $now)) {
            return false;
        }

        $output = $this->calculator->calculate($row->getInput(), $row->getInputNotes(), AgentFacts::fromArray($facts));
        $row->complete($facts, $output, $now);

        $this->audit->log(AuditAction::RowProcessed, job: $row->getJob(), agent: $agent, context: ['row' => $row->getRowNumber()]);
        $this->afterRowFinished($row->getJob());
        $this->publisher->rowProcessed($row->getJob(), $row);

        return true;
    }

    public function submitFailure(AgentDevice $agent, JobRow $row, AgentFailureCode $code, string $message): bool
    {
        $now = new \DateTimeImmutable();
        if (!$row->isLeasedBy($agent, $now)) {
            return false;
        }

        $job = $row->getJob();
        $this->audit->log(AuditAction::RowFailed, job: $job, agent: $agent, context: [
            'row' => $row->getRowNumber(),
            'code' => $code->value,
        ]);

        if ($code->pausesJob()) {
            // Not the row's fault: give it back untouched and wait for the operator.
            $row->requeue();
            $job->transitionTo(JobStatus::Paused, $code->message());
            $this->em->flush();
            $this->rows->requeueLeased($job);
            $this->publisher->jobChanged($job);

            return true;
        }

        $row->release(\sprintf('%s: %s', $code->value, mb_substr($message, 0, 300)));
        $this->afterRowFinished($job);
        $this->publisher->rowProcessed($job, $row);

        return true;
    }

    private function afterRowFinished(Job $job): void
    {
        $this->em->flush();

        $counts = $this->rows->countFinished($job);
        $job->updateCounters($counts['done'], $counts['failed']);

        if ($job->isFullyProcessed() && JobStatus::Running === $job->getStatus()) {
            $job->transitionTo(JobStatus::Finalizing, 'Формування XLSX…');
            $this->em->flush();
            $this->bus->dispatch(new BuildJobResult($job->getId()->toRfc4122()));
        } else {
            $this->em->flush();
        }

        $this->publisher->jobChanged($job);
    }
}
