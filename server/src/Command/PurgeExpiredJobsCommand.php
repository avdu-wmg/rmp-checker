<?php

declare(strict_types=1);

namespace App\Command;

use App\Message\PurgeExpiredJobs;
use App\MessageHandler\PurgeExpiredJobsHandler;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;

/** Entry point for the Kubernetes CronJob; runs the purge synchronously. */
#[AsCommand(name: 'app:retention:purge', description: 'Delete jobs, rows and files past their retention period')]
final class PurgeExpiredJobsCommand extends Command
{
    public function __construct(private readonly PurgeExpiredJobsHandler $handler)
    {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        ($this->handler)(new PurgeExpiredJobs());
        (new SymfonyStyle($input, $output))->success('Retention purge finished.');

        return Command::SUCCESS;
    }
}
