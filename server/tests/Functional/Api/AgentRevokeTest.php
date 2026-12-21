<?php

declare(strict_types=1);

namespace App\Tests\Functional\Api;

use App\Entity\AgentDevice;
use App\Entity\AuditEvent;
use App\Entity\User;
use App\Enum\AuditAction;
use App\Service\TokenGenerator;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class AgentRevokeTest extends WebTestCase
{
    private KernelBrowser $client;
    private EntityManagerInterface $em;

    protected function setUp(): void
    {
        $this->client = self::createClient();
        $em = self::getContainer()->get(EntityManagerInterface::class);
        self::assertInstanceOf(EntityManagerInterface::class, $em);
        $this->em = $em;
    }

    public function testAgentRevokesItsOwnToken(): void
    {
        [$agent, $token] = $this->createAgent();

        $this->post('/api/agent/revoke', $token);

        self::assertResponseStatusCodeSame(204);
        $this->em->clear();
        $reloaded = $this->em->find(AgentDevice::class, $agent->getId());
        self::assertNotNull($reloaded);
        self::assertTrue($reloaded->isRevoked());

        $events = $this->em->getRepository(AuditEvent::class)->findBy([
            'action' => AuditAction::AgentRevoked,
            'agentId' => $agent->getId(),
        ]);
        self::assertCount(1, $events);
        self::assertSame(['by' => 'agent'], $events[0]->getContext());
        self::assertSame($agent->getOwner()->getId()->toRfc4122(), $events[0]->getActorId()?->toRfc4122());
    }

    public function testRevokedTokenIsRejectedAfterwards(): void
    {
        [, $token] = $this->createAgent();

        $this->post('/api/agent/revoke', $token);
        self::assertResponseStatusCodeSame(204);

        $this->post('/api/agent/claim', $token);
        self::assertResponseStatusCodeSame(401);

        $this->post('/api/agent/revoke', $token);
        self::assertResponseStatusCodeSame(401);
    }

    public function testOutdatedAgentCanStillRevoke(): void
    {
        [, $token] = $this->createAgent();

        $this->post('/api/agent/claim', $token, '1.0.0');
        self::assertResponseStatusCodeSame(426);

        $this->post('/api/agent/revoke', $token, '1.0.0');
        self::assertResponseStatusCodeSame(204);
    }

    public function testRevokeRequiresToken(): void
    {
        $this->client->request('POST', '/api/agent/revoke', server: ['HTTP_X_AGENT_VERSION' => '5.0.0']);

        self::assertResponseStatusCodeSame(401);
    }

    /** @return array{AgentDevice, string} */
    private function createAgent(): array
    {
        $tokens = self::getContainer()->get(TokenGenerator::class);
        self::assertInstanceOf(TokenGenerator::class, $tokens);
        $owner = new User(\sprintf('agent-%s@example.test', bin2hex(random_bytes(4))), 'Тестова Марія');
        $token = $tokens->secret();
        $agent = new AgentDevice($owner, 'Chrome · Linux', $tokens->hashToken($token));

        $this->em->persist($owner);
        $this->em->persist($agent);
        $this->em->flush();

        return [$agent, $token];
    }

    private function post(string $uri, string $token, string $version = '5.0.0'): void
    {
        $this->client->request('POST', $uri, server: [
            'HTTP_AUTHORIZATION' => 'Bearer '.$token,
            'HTTP_X_AGENT_VERSION' => $version,
            'CONTENT_TYPE' => 'application/json',
        ]);
    }
}
