<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\User;
use App\Repository\AgentDeviceRepository;
use App\Repository\JobRepository;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

final class DashboardController extends AbstractController
{
    #[Route('/', name: 'app_dashboard')]
    public function index(#[CurrentUser] User $user, JobRepository $jobs, AgentDeviceRepository $agents): Response
    {
        return $this->render('dashboard/index.html.twig', [
            'jobs' => $jobs->findVisibleTo($user, 50),
            'agents' => $agents->findForOwner($user),
            'now' => new \DateTimeImmutable(),
        ]);
    }
}
