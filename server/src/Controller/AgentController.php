<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\AgentDevice;
use App\Entity\User;
use App\Repository\AgentDeviceRepository;
use App\Service\AgentPairingService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

#[Route('/agents')]
final class AgentController extends AbstractController
{
    #[Route('', name: 'agent_index', methods: ['GET'])]
    public function index(#[CurrentUser] User $user, AgentDeviceRepository $agents): Response
    {
        return $this->render('agent/index.html.twig', [
            'agents' => $agents->findForOwner($user),
            'now' => new \DateTimeImmutable(),
        ]);
    }

    #[Route('/pair', name: 'agent_pair', methods: ['POST'])]
    public function pair(#[CurrentUser] User $user, Request $request, AgentPairingService $pairing): Response
    {
        if (!$this->isCsrfTokenValid('agent_pair', (string) $request->request->get('_token'))) {
            throw $this->createAccessDeniedException();
        }

        $issued = $pairing->issueCode($user);

        return $this->render('agent/pair_code.html.twig', [
            'code' => $issued['code'],
            'expiresAt' => $issued['expiresAt'],
            'serverUrl' => $request->getSchemeAndHttpHost(),
        ]);
    }

    #[Route('/{id}/revoke', name: 'agent_revoke', methods: ['POST'])]
    public function revoke(#[CurrentUser] User $user, AgentDevice $agent, Request $request, AgentPairingService $pairing): Response
    {
        if (!$agent->getOwner()->getId()->equals($user->getId()) && !$user->isAdmin()) {
            throw $this->createAccessDeniedException();
        }
        if (!$this->isCsrfTokenValid('agent_revoke_'.$agent->getId(), (string) $request->request->get('_token'))) {
            throw $this->createAccessDeniedException();
        }

        $pairing->revoke($agent, $user);
        $this->addFlash('success', 'Агента відключено.');

        return $this->redirectToRoute('agent_index');
    }
}
