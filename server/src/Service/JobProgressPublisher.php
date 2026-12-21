<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\Job;
use App\Entity\JobRow;
use Psr\Log\LoggerInterface;
use Symfony\Component\Mercure\HubInterface;
use Symfony\Component\Mercure\Update;
use Twig\Environment;

/**
 * Pushes Turbo Stream fragments to the job page through Mercure.
 * Updates are private: only subscribers authorized for the job topic receive them.
 */
final class JobProgressPublisher
{
    public function __construct(
        private readonly HubInterface $hub,
        private readonly Environment $twig,
        private readonly LoggerInterface $logger,
    ) {
    }

    public static function topic(Job $job): string
    {
        return 'jobs/'.$job->getId()->toRfc4122();
    }

    public function rowProcessed(Job $job, JobRow $row): void
    {
        $this->publish($job, $this->twig->render('job/_row_processed.stream.html.twig', [
            'job' => $job,
            'row' => $row,
        ]));
    }

    public function jobChanged(Job $job): void
    {
        $this->publish($job, $this->twig->render('job/_status.stream.html.twig', ['job' => $job]));
    }

    private function publish(Job $job, string $html): void
    {
        try {
            $this->hub->publish(new Update(self::topic($job), $html, private: true));
        } catch (\Throwable $e) {
            // Live updates are best effort; the page also refreshes on reload.
            $this->logger->warning('Mercure publish failed: {message}', ['message' => $e->getMessage()]);
        }
    }
}
