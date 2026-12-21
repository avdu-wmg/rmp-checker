<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\Job;
use App\Entity\User;
use App\Enum\AuditAction;
use App\Enum\JobStatus;
use App\Form\UploadJobType;
use App\Message\BuildJobResult;
use App\Message\ImportJobRows;
use App\Repository\JobRowRepository;
use App\Security\JobVoter;
use App\Service\AuditLogger;
use App\Service\FileStorage;
use App\Service\JobProgressPublisher;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Symfony\Component\Uid\Uuid;

#[Route('/jobs')]
final class JobController extends AbstractController
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly AuditLogger $audit,
        private readonly MessageBusInterface $bus,
        private readonly JobProgressPublisher $publisher,
    ) {
    }

    #[Route('/new', name: 'job_new', methods: ['GET', 'POST'])]
    public function new(
        #[CurrentUser] User $user,
        Request $request,
        FileStorage $storage,
        #[Autowire('%env(int:RETENTION_DAYS)%')] int $retentionDays,
    ): Response {
        $form = $this->createForm(UploadJobType::class);
        $form->handleRequest($request);

        if ($form->isSubmitted() && $form->isValid()) {
            /** @var UploadedFile $file */
            $file = $form->get('file')->getData();
            $jobId = Uuid::v7();
            $key = $storage->storeUpload($jobId, $file->getPathname());

            $job = new Job(
                owner: $user,
                originalFileName: mb_substr($file->getClientOriginalName(), 0, 255),
                inputStorageKey: $key,
                fileSize: (int) $file->getSize(),
                fileSha256: (string) hash_file('sha256', $file->getPathname()),
                startRow: (int) $form->get('startRow')->getData(),
                expiresAt: new \DateTimeImmutable(\sprintf('+%d days', $retentionDays)),
            );
            // Keep storage key and entity id aligned.
            (new \ReflectionProperty(Job::class, 'id'))->setValue($job, $jobId);

            $this->em->persist($job);
            $this->audit->log(AuditAction::JobUploaded, $user, $job, context: ['size' => $job->getFileSize()]);
            $this->em->flush();

            $this->bus->dispatch(new ImportJobRows($jobId->toRfc4122()));

            return $this->redirectToRoute('job_show', ['id' => $jobId]);
        }

        return $this->render('job/new.html.twig', ['form' => $form]);
    }

    #[Route('/{id}', name: 'job_show', methods: ['GET'])]
    #[IsGranted(JobVoter::VIEW, 'job')]
    public function show(Job $job, JobRowRepository $rows): Response
    {
        return $this->render('job/show.html.twig', [
            'job' => $job,
            'rows' => $rows->findRecentlyProcessed($job, 1000),
            'topic' => JobProgressPublisher::topic($job),
        ]);
    }

    #[Route('/{id}/stop', name: 'job_stop', methods: ['POST'])]
    #[IsGranted(JobVoter::CONTROL, 'job')]
    public function stop(#[CurrentUser] User $user, Job $job, Request $request, JobRowRepository $rows): Response
    {
        $this->assertCsrf($request, 'job_control_'.$job->getId());

        if (\in_array($job->getStatus(), [JobStatus::Queued, JobStatus::Running, JobStatus::Paused], true)) {
            $job->transitionTo(JobStatus::Stopped, 'Перевірку зупинено оператором.');
            $rows->requeueLeased($job);
            $this->audit->log(AuditAction::JobStopped, $user, $job);
            $this->em->flush();
            // Partial result, like the legacy "download partial result" button.
            $this->bus->dispatch(new BuildJobResult($job->getId()->toRfc4122()));
            $this->publisher->jobChanged($job);
        }

        return $this->redirectToRoute('job_show', ['id' => $job->getId()]);
    }

    #[Route('/{id}/resume', name: 'job_resume', methods: ['POST'])]
    #[IsGranted(JobVoter::CONTROL, 'job')]
    public function resume(#[CurrentUser] User $user, Job $job, Request $request): Response
    {
        $this->assertCsrf($request, 'job_control_'.$job->getId());

        if (\in_array($job->getStatus(), [JobStatus::Stopped, JobStatus::Paused], true)) {
            $job->transitionTo(JobStatus::Queued, 'Продовження. Очікування агента.');
            $this->audit->log(AuditAction::JobResumed, $user, $job);
            $this->em->flush();
            $this->publisher->jobChanged($job);
        }

        return $this->redirectToRoute('job_show', ['id' => $job->getId()]);
    }

    #[Route('/{id}/download', name: 'job_download', methods: ['GET'])]
    #[IsGranted(JobVoter::VIEW, 'job')]
    public function download(#[CurrentUser] User $user, Job $job, FileStorage $storage): Response
    {
        $key = $job->getResultStorageKey() ?? throw $this->createNotFoundException('Результат ще не сформовано.');

        $this->audit->log(AuditAction::ResultDownloaded, $user, $job);
        $this->em->flush();

        $response = new StreamedResponse(static function () use ($storage, $key): void {
            $stream = $storage->readStream($key);
            fpassthru($stream);
            fclose($stream);
        });
        $response->headers->set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $response->headers->set('Content-Disposition', HeaderUtils::makeDisposition(
            HeaderUtils::DISPOSITION_ATTACHMENT,
            $job->resultFileName(),
            'result.xlsx',
        ));
        $response->headers->set('Cache-Control', 'no-store');

        return $response;
    }

    #[Route('/{id}/delete', name: 'job_delete', methods: ['POST'])]
    #[IsGranted(JobVoter::DELETE, 'job')]
    public function delete(#[CurrentUser] User $user, Job $job, Request $request, FileStorage $storage, JobRowRepository $rows): Response
    {
        $this->assertCsrf($request, 'job_delete_'.$job->getId());

        $storage->deleteJobFiles($job->getId());
        $rows->deleteForJob($job);
        $this->audit->log(AuditAction::JobDeleted, $user, context: ['jobId' => $job->getId()->toRfc4122()]);
        $this->em->remove($job);
        $this->em->flush();

        $this->addFlash('success', 'Перевірку та її файли видалено.');

        return $this->redirectToRoute('app_dashboard');
    }

    private function assertCsrf(Request $request, string $id): void
    {
        if (!$this->isCsrfTokenValid($id, (string) $request->request->get('_token'))) {
            throw $this->createAccessDeniedException('Invalid CSRF token.');
        }
    }
}
