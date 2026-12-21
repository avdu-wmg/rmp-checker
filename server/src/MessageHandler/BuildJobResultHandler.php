<?php

declare(strict_types=1);

namespace App\MessageHandler;

use App\Entity\Job;
use App\Enum\JobStatus;
use App\Message\BuildJobResult;
use App\Service\FileStorage;
use App\Service\JobProgressPublisher;
use App\Spreadsheet\ResultWriter;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * Builds the result workbook. Also used for partial results of stopped/paused jobs:
 * in that case the job status is left untouched.
 */
#[AsMessageHandler]
final class BuildJobResultHandler
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly FileStorage $storage,
        private readonly ResultWriter $writer,
        private readonly JobProgressPublisher $publisher,
    ) {
    }

    public function __invoke(BuildJobResult $message): void
    {
        $job = $this->em->find(Job::class, $message->jobId);
        if (null === $job) {
            return;
        }

        $input = $this->storage->downloadToTemp($job->getInputStorageKey());
        $output = $this->storage->tempPath();

        try {
            $this->writer->write($job, $input, $output);
            $job->setResultStorageKey($this->storage->storeResult($job->getId(), $output));

            if (JobStatus::Finalizing === $job->getStatus()) {
                $job->transitionTo(JobStatus::Completed, 'Результат готовий до завантаження.');
            }
        } catch (\Throwable $e) {
            if (JobStatus::Finalizing === $job->getStatus()) {
                $job->transitionTo(JobStatus::Failed, 'Не вдалося сформувати XLSX: '.$e->getMessage());
            }
            throw $e;
        } finally {
            @unlink($input);
            @unlink($output);
            $this->em->flush();
            $this->publisher->jobChanged($job);
        }
    }
}
