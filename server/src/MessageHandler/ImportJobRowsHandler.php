<?php

declare(strict_types=1);

namespace App\MessageHandler;

use App\Entity\Job;
use App\Entity\JobRow;
use App\Enum\JobStatus;
use App\Input\RowExtractor;
use App\Input\RowPreparer;
use App\Message\ImportJobRows;
use App\Service\FileStorage;
use App\Service\JobProgressPublisher;
use App\Spreadsheet\SpreadsheetException;
use App\Spreadsheet\Workbook;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

#[AsMessageHandler]
final class ImportJobRowsHandler
{
    private const int BATCH_SIZE = 200;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly FileStorage $storage,
        private readonly RowExtractor $extractor,
        private readonly RowPreparer $preparer,
        private readonly JobProgressPublisher $publisher,
    ) {
    }

    public function __invoke(ImportJobRows $message): void
    {
        $job = $this->em->find(Job::class, $message->jobId);
        if (null === $job || JobStatus::Importing !== $job->getStatus()) {
            return;
        }

        $path = $this->storage->downloadToTemp($job->getInputStorageKey());

        try {
            $rows = $this->extractor->extract(Workbook::open($path), $job->getStartRow());
        } catch (SpreadsheetException $e) {
            $job->transitionTo(JobStatus::Failed, $e->getMessage());
            $this->em->flush();
            $this->publisher->jobChanged($job);

            return;
        } finally {
            @unlink($path);
        }

        if ([] === $rows) {
            $job->transitionTo(JobStatus::Failed, 'Починаючи з указаного рядка даних не знайдено.');
            $this->em->flush();
            $this->publisher->jobChanged($job);

            return;
        }

        $jobId = $job->getId();
        foreach ($rows as $i => $row) {
            $prepared = $this->preparer->prepare($row);
            $this->em->persist(new JobRow($job, $prepared->rowNumber, $prepared->input, $prepared->notes));

            if (0 === ($i + 1) % self::BATCH_SIZE) {
                $this->em->flush();
                $this->em->clear();
                $job = $this->em->find(Job::class, $jobId) ?? throw new \LogicException('Job disappeared during import.');
            }
        }

        $job->setTotalRows(\count($rows));
        $job->transitionTo(JobStatus::Queued, \sprintf('Підготовлено %d рядків. Очікування агента.', \count($rows)));
        $this->em->flush();
        $this->publisher->jobChanged($job);
    }
}
