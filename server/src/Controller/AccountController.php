<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\User;
use App\Form\AccountSettingsType;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

final class AccountController extends AbstractController
{
    #[Route('/account', name: 'app_account', methods: ['GET', 'POST'])]
    public function settings(#[CurrentUser] User $user, Request $request, EntityManagerInterface $em): Response
    {
        $form = $this->createForm(AccountSettingsType::class, ['agentDelayMs' => $user->getAgentDelayMs()]);
        $form->handleRequest($request);

        if ($form->isSubmitted() && $form->isValid()) {
            $user->setAgentDelayMs((int) $form->get('agentDelayMs')->getData());
            $em->flush();
            $this->addFlash('success', 'Налаштування збережено.');

            return $this->redirectToRoute('app_account');
        }

        return $this->render('account/settings.html.twig', ['form' => $form]);
    }
}
