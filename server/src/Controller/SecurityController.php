<?php

declare(strict_types=1);

namespace App\Controller;

use App\Form\SetPasswordType;
use App\Repository\UserRepository;
use App\Service\TokenGenerator;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Authentication\AuthenticationUtils;

final class SecurityController extends AbstractController
{
    #[Route('/login', name: 'app_login')]
    public function login(AuthenticationUtils $authenticationUtils): Response
    {
        if (null !== $this->getUser()) {
            return $this->redirectToRoute('app_dashboard');
        }

        return $this->render('security/login.html.twig', [
            'last_username' => $authenticationUtils->getLastUsername(),
            'error' => $authenticationUtils->getLastAuthenticationError(),
        ]);
    }

    #[Route('/logout', name: 'app_logout')]
    public function logout(): never
    {
        throw new \LogicException('Handled by the firewall.');
    }

    /** One-time link sent by an administrator to set the initial password. */
    #[Route('/activate/{email}/{token}', name: 'app_activate')]
    public function activate(
        string $email,
        string $token,
        Request $request,
        UserRepository $users,
        TokenGenerator $tokens,
        UserPasswordHasherInterface $hasher,
        EntityManagerInterface $em,
    ): Response {
        $user = $users->findOneByEmail($email);
        if (null === $user || !$user->isActivationTokenValid($tokens->hashToken($token), new \DateTimeImmutable())) {
            throw $this->createNotFoundException('Посилання недійсне або прострочене.');
        }

        $form = $this->createForm(SetPasswordType::class);
        $form->handleRequest($request);

        if ($form->isSubmitted() && $form->isValid()) {
            $user->setPassword($hasher->hashPassword($user, (string) $form->get('password')->getData()));
            $em->flush();
            $this->addFlash('success', 'Пароль встановлено. Увійдіть та налаштуйте двофакторну автентифікацію.');

            return $this->redirectToRoute('app_login');
        }

        return $this->render('security/activate.html.twig', ['form' => $form, 'user' => $user]);
    }
}
