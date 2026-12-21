<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\Job;
use App\Entity\User;
use App\Enum\JobStatus;
use App\Enum\UserRole;
use App\Spreadsheet\Workbook;
use App\Tests\Support\XlsxFactory;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\DomCrawler\Field\FileFormField;

/**
 * Full round trip: operator uploads a file, pairs an agent, the agent claims
 * rows and submits facts, the server builds the result workbook.
 */
final class AgentFlowTest extends WebTestCase
{
    private KernelBrowser $client;
    private EntityManagerInterface $em;

    protected function setUp(): void
    {
        $this->client = static::createClient();
        $em = static::getContainer()->get(EntityManagerInterface::class);
        self::assertInstanceOf(EntityManagerInterface::class, $em);
        $this->em = $em;
    }

    public function testOperatorFileIsProcessedThroughAgent(): void
    {
        $operator = $this->createUser('operator@example.test');
        $this->client->loginUser($operator);

        $jobId = $this->upload();
        $job = $this->job($jobId);
        self::assertSame(JobStatus::Queued, $job->getStatus());
        self::assertSame(2, $job->getTotalRows());

        $token = $this->pairAgent();

        // Row 3: both lookups requested, birthday already normalized.
        $task = $this->claim($token);
        self::assertSame(3, $task['rowNumber']);
        self::assertSame('01.02.1980', $task['input']['missing']['birthday']);
        self::assertSame('ТЕСТОВА', $task['input']['owner']['lastName']);

        $this->agentPost($token, "/api/agent/tasks/{$task['taskId']}/result", ['facts' => [
            'evg' => ['status' => 'ok', 'exactMatchFound' => false],
            'missingRegister' => ['status' => 'ok', 'recordFound' => true, 'questionnaireFound' => true],
            'dndekc' => ['status' => 'ok', 'candidates' => [
                ['cardNumber' => 'АЦК-7', 'erdr' => '12024000000000001', 'hasMatch' => true, 'iconCard' => true],
            ]],
        ]]);
        self::assertResponseIsSuccessful();

        // Row 4: no owner data, date had a leading apostrophe.
        $task = $this->claim($token);
        self::assertSame(4, $task['rowNumber']);
        self::assertNull($task['input']['owner']);

        $this->agentPost($token, "/api/agent/tasks/{$task['taskId']}/result", ['facts' => [
            'evg' => ['status' => 'http_error', 'httpStatus' => 500],
            'missingRegister' => ['status' => 'ok', 'recordFound' => false],
            'dndekc' => ['status' => 'skipped'],
        ]]);
        self::assertResponseIsSuccessful();

        $this->agentPost($token, '/api/agent/claim', []);
        self::assertResponseStatusCodeSame(204);

        $job = $this->job($jobId);
        self::assertSame(JobStatus::Completed, $job->getStatus());
        self::assertNotNull($job->getResultStorageKey());

        $this->client->request('GET', "/jobs/{$jobId}/download");
        self::assertResponseIsSuccessful();
        $path = tempnam(sys_get_temp_dir(), 'res_');
        file_put_contents($path, $this->client->getInternalResponse()->getContent());
        $book = Workbook::open($path);
        unlink($path);

        self::assertSame('Анкета ЄВГ', $book->getText('Q1'));
        self::assertSame('Так', $book->getText('Q3'));
        self::assertSame('АЦК-7', $book->getText('R3'));
        self::assertSame('Так', $book->getText('T3'));
        self::assertSame('Анкета знайдена в РЗ', $book->getText('N3'));
        self::assertSame('Ні', $book->getText('Q4'));
        self::assertSame('Дата виправлена: 5.6.1975 → 05.06.1975; ЄВГ HTTP 500; ДНДЕКЦ: відсутні дані у H–J', $book->getText('N4'));
    }

    public function testAuthFailurePausesJobAndRequeuesRow(): void
    {
        $this->client->loginUser($this->createUser('pause@example.test'));
        $jobId = $this->upload();
        $token = $this->pairAgent();

        $task = $this->claim($token);
        $this->agentPost($token, "/api/agent/tasks/{$task['taskId']}/failure", ['code' => 'AUTH_REQUIRED', 'message' => 'redirect to /auth/']);
        self::assertResponseIsSuccessful();
        self::assertSame(JobStatus::Paused, $this->job($jobId)->getStatus());

        $this->agentPost($token, '/api/agent/claim', []);
        self::assertResponseStatusCodeSame(204, 'paused jobs hand out nothing');
    }

    public function testOtherOperatorCannotSeeJobButAdminCan(): void
    {
        $this->client->loginUser($this->createUser('owner@example.test'));
        $jobId = $this->upload();

        $this->client->loginUser($this->createUser('stranger@example.test'));
        $this->client->request('GET', "/jobs/{$jobId}");
        self::assertResponseStatusCodeSame(403);

        $this->client->loginUser($this->createUser('admin@example.test', UserRole::Admin));
        $this->client->request('GET', "/jobs/{$jobId}");
        self::assertResponseIsSuccessful();
    }

    public function testOutdatedAgentIsRejected(): void
    {
        $this->client->request('POST', '/api/agent/claim', server: ['HTTP_X_AGENT_VERSION' => '4.3.16']);
        self::assertResponseStatusCodeSame(426);
    }

    public function testClaimRequiresToken(): void
    {
        $this->agentPost('not-a-token', '/api/agent/claim', []);
        self::assertResponseStatusCodeSame(401);
    }

    private function createUser(string $email, UserRole $role = UserRole::Operator): User
    {
        $user = new User($email, 'Тестовий Користувач', $role);
        $user->setPassword('unused');
        $user->setTotpSecret('JBSWY3DPEHPK3PXP');
        $this->em->persist($user);
        $this->em->flush();

        return $user;
    }

    private function upload(): string
    {
        $crawler = $this->client->request('GET', '/jobs/new');
        self::assertResponseIsSuccessful();

        $form = $crawler->selectButton('Завантажити та поставити в чергу')->form();
        $field = $form['upload_job[file]'];
        self::assertInstanceOf(FileFormField::class, $field);
        $field->upload(XlsxFactory::typical());
        $this->client->submit($form);
        self::assertResponseRedirects();

        $location = (string) $this->client->getResponse()->headers->get('Location');

        return basename($location);
    }

    private function pairAgent(): string
    {
        $crawler = $this->client->request('GET', '/agents');
        $this->client->submit($crawler->selectButton('Підключити нового агента')->form());
        self::assertResponseIsSuccessful();

        $code = trim($this->client->getCrawler()->filter('.pair-code')->text());
        $this->agentPost(null, '/api/agent/pair', ['code' => $code, 'deviceName' => 'Test Chrome']);
        self::assertResponseStatusCodeSame(201);

        return $this->json()['token'];
    }

    /** @return array<string, mixed> */
    private function claim(string $token): array
    {
        $this->agentPost($token, '/api/agent/claim', []);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @param array<string, mixed> $body */
    private function agentPost(?string $token, string $uri, array $body): void
    {
        $server = ['CONTENT_TYPE' => 'application/json', 'HTTP_X_AGENT_VERSION' => '5.0.0'];
        if (null !== $token) {
            $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        }
        $this->client->request('POST', $uri, server: $server, content: json_encode($body, \JSON_THROW_ON_ERROR));
    }

    /** @return array<string, mixed> */
    private function json(): array
    {
        return json_decode((string) $this->client->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
    }

    private function job(string $id): Job
    {
        $this->em->clear();

        return $this->em->find(Job::class, $id) ?? throw new \RuntimeException('job not found');
    }
}
