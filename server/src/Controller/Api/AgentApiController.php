<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\JobRow;
use App\Enum\AgentFailureCode;
use App\Repository\JobRowRepository;
use App\Security\AgentUser;
use App\Service\AgentPairingService;
use App\Service\AgentTaskService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\RateLimiter\RateLimiterFactory;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** Contract: docs/agent-api.md */
#[Route('/api/agent', format: 'json')]
final class AgentApiController extends AbstractController
{
    public function __construct(
        private readonly AgentTaskService $tasks,
        private readonly JobRowRepository $rows,
        private readonly EntityManagerInterface $em,
    ) {
    }

    #[Route('/pair', name: 'api_agent_pair', methods: ['POST'])]
    public function pair(Request $request, AgentPairingService $pairing, RateLimiterFactory $agentPairingLimiter): JsonResponse
    {
        if (!$agentPairingLimiter->create($request->getClientIp() ?? 'unknown')->consume()->isAccepted()) {
            return $this->error('too_many_attempts', 'Забагато спроб. Спробуйте пізніше.', Response::HTTP_TOO_MANY_REQUESTS);
        }

        $body = $request->toArray();
        $result = $pairing->pair((string) ($body['code'] ?? ''), (string) ($body['deviceName'] ?? 'Chrome'));

        if (null === $result) {
            return $this->error('invalid_code', 'Код недійсний або прострочений.', Response::HTTP_BAD_REQUEST);
        }

        return $this->json([
            'token' => $result['token'],
            'agentId' => $result['agent']->getId()->toRfc4122(),
            'user' => $result['agent']->getOwner()->getFullName(),
        ], Response::HTTP_CREATED);
    }

    #[Route('/claim', name: 'api_agent_claim', methods: ['POST'])]
    #[IsGranted('ROLE_AGENT')]
    public function claim(#[CurrentUser] AgentUser $user, Request $request): Response
    {
        $agent = $user->getAgent();
        $agent->touch(new \DateTimeImmutable(), $request->headers->get('X-Agent-Version'));

        $row = $this->tasks->claim($agent);
        $this->em->flush();

        if (null === $row) {
            return new Response(null, Response::HTTP_NO_CONTENT);
        }

        return $this->json([
            'taskId' => $row->getId()->toRfc4122(),
            'jobId' => $row->getJob()->getId()->toRfc4122(),
            'rowNumber' => $row->getRowNumber(),
            'leaseUntil' => $row->getLeaseUntil()?->format(\DATE_ATOM),
            'delayMs' => $agent->getOwner()->getAgentDelayMs(),
            'input' => $row->getInput(),
        ]);
    }

    #[Route('/tasks/{id}/heartbeat', name: 'api_agent_heartbeat', methods: ['POST'])]
    #[IsGranted('ROLE_AGENT')]
    public function heartbeat(#[CurrentUser] AgentUser $user, string $id): JsonResponse
    {
        $until = $this->tasks->heartbeat($user->getAgent(), $this->findRow($id));

        return null === $until
            ? $this->error('lease_lost', 'Задачу передано іншому агенту або її скасовано.', Response::HTTP_CONFLICT)
            : $this->json(['leaseUntil' => $until->format(\DATE_ATOM)]);
    }

    #[Route('/tasks/{id}/result', name: 'api_agent_result', methods: ['POST'])]
    #[IsGranted('ROLE_AGENT')]
    public function result(#[CurrentUser] AgentUser $user, string $id, Request $request): JsonResponse
    {
        $facts = $request->toArray()['facts'] ?? null;
        if (!\is_array($facts)) {
            return $this->error('invalid_payload', 'Поле facts обовʼязкове.', Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return $this->tasks->submitResult($user->getAgent(), $this->findRow($id), $facts)
            ? $this->json(['ok' => true])
            : $this->error('lease_lost', 'Задачу передано іншому агенту або її скасовано.', Response::HTTP_CONFLICT);
    }

    #[Route('/tasks/{id}/failure', name: 'api_agent_failure', methods: ['POST'])]
    #[IsGranted('ROLE_AGENT')]
    public function failure(#[CurrentUser] AgentUser $user, string $id, Request $request): JsonResponse
    {
        $body = $request->toArray();
        $code = AgentFailureCode::tryFrom((string) ($body['code'] ?? '')) ?? AgentFailureCode::Unknown;

        return $this->tasks->submitFailure($user->getAgent(), $this->findRow($id), $code, (string) ($body['message'] ?? ''))
            ? $this->json(['ok' => true, 'paused' => $code->pausesJob()])
            : $this->error('lease_lost', 'Задачу передано іншому агенту або її скасовано.', Response::HTTP_CONFLICT);
    }

    #[Route('/revoke', name: 'api_agent_revoke', methods: ['POST'])]
    #[IsGranted('ROLE_AGENT')]
    public function revoke(#[CurrentUser] AgentUser $user, AgentPairingService $pairing): Response
    {
        $pairing->revokeSelf($user->getAgent());

        return new Response(null, Response::HTTP_NO_CONTENT);
    }

    private function findRow(string $id): JobRow
    {
        return $this->rows->find($id) ?? throw $this->createNotFoundException();
    }

    private function error(string $code, string $message, int $status): JsonResponse
    {
        return $this->json(['error' => $code, 'message' => $message], $status);
    }
}
