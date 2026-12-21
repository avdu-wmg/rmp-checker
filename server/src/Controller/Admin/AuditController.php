<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Repository\AuditEventRepository;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[Route('/admin/audit')]
#[IsGranted('ROLE_ADMIN')]
final class AuditController extends AbstractController
{
    #[Route('', name: 'admin_audit_index', methods: ['GET'])]
    public function index(AuditEventRepository $events): Response
    {
        return $this->render('admin/audit/index.html.twig', ['events' => $events->findLatest(500)]);
    }
}
