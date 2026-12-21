<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\AuditEvent;
use App\Entity\Job;
use App\Entity\JobRow;
use App\Entity\User;
use App\Enum\AuditAction;
use App\Message\PurgeExpiredJobs;
use App\MessageHandler\PurgeExpiredJobsHandler;
use App\Service\FileStorage;
use App\Tests\Support\XlsxFactory;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Uid\Uuid;

final class RetentionTest extends KernelTestCase
{
    public function testExpiredJobsArePurgedAndAuditKept(): void
    {
        self::bootKernel();
        $container = static::getContainer();
        $em = $container->get(EntityManagerInterface::class);
        $storage = $container->get(FileStorage::class);
        $handler = $container->get(PurgeExpiredJobsHandler::class);
        self::assertInstanceOf(EntityManagerInterface::class, $em);
        self::assertInstanceOf(FileStorage::class, $storage);
        self::assertInstanceOf(PurgeExpiredJobsHandler::class, $handler);

        $user = new User('retention@example.test', 'Тест');
        $em->persist($user);

        $expired = $this->job($user, $storage, new \DateTimeImmutable('-1 day'));
        $fresh = $this->job($user, $storage, new \DateTimeImmutable('+10 days'));
        $em->persist($expired);
        $em->persist($fresh);
        $em->persist(new JobRow($expired, 3, ['kp' => '', 'missing' => null, 'owner' => null]));
        $em->flush();

        $expiredId = $expired->getId()->toRfc4122();
        $freshId = $fresh->getId()->toRfc4122();

        $handler(new PurgeExpiredJobs());
        $em->clear();

        self::assertNull($em->find(Job::class, $expiredId));
        self::assertNotNull($em->find(Job::class, $freshId));
        self::assertSame(0, $em->getRepository(JobRow::class)->count([]));

        $events = $em->getRepository(AuditEvent::class)->findBy(['action' => AuditAction::RetentionPurged]);
        self::assertCount(1, $events);
        self::assertSame($expiredId, $events[0]->getContext()['jobId'] ?? null);

        $this->expectException(\League\Flysystem\UnableToReadFile::class);
        $storage->readStream("jobs/{$expiredId}/input.xlsx");
    }

    private function job(User $user, FileStorage $storage, \DateTimeImmutable $expiresAt): Job
    {
        $id = Uuid::v7();
        $path = XlsxFactory::typical();
        $key = $storage->storeUpload($id, $path);
        unlink($path);

        $job = new Job($user, 'f.xlsx', $key, 1, str_repeat('0', 64), 3, $expiresAt);
        (new \ReflectionProperty(Job::class, 'id'))->setValue($job, $id);

        return $job;
    }
}
