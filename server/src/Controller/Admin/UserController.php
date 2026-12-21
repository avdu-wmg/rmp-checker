<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Entity\User;
use App\Enum\AuditAction;
use App\Form\CreateUserType;
use App\Repository\UserRepository;
use App\Service\AuditLogger;
use App\Service\TokenGenerator;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[Route('/admin/users')]
#[IsGranted('ROLE_ADMIN')]
final class UserController extends AbstractController
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly AuditLogger $audit,
    ) {
    }

    #[Route('', name: 'admin_user_index', methods: ['GET'])]
    public function index(UserRepository $users): Response
    {
        return $this->render('admin/user/index.html.twig', ['users' => $users->findAllOrdered()]);
    }

    #[Route('/new', name: 'admin_user_new', methods: ['GET', 'POST'])]
    public function new(#[CurrentUser] User $admin, Request $request, UserRepository $users, TokenGenerator $tokens): Response
    {
        $form = $this->createForm(CreateUserType::class);
        $form->handleRequest($request);

        if ($form->isSubmitted() && $form->isValid()) {
            $data = $form->getData() ?? throw new \LogicException('Submitted form has no data.');
            if (null !== $users->findOneByEmail($data['email'])) {
                $this->addFlash('error', 'Користувач з таким email уже існує.');

                return $this->redirectToRoute('admin_user_new');
            }

            $user = new User($data['email'], $data['fullName'], $data['role']);
            $token = $tokens->secret();
            $user->issueActivationToken($tokens->hashToken($token), new \DateTimeImmutable('+72 hours'));

            $this->em->persist($user);
            $this->audit->log(AuditAction::UserCreated, $admin, context: ['userId' => $user->getId()->toRfc4122(), 'role' => $user->getRole()->value]);
            $this->em->flush();

            // The link is shown once to the administrator, who passes it on through a trusted channel.
            return $this->render('admin/user/created.html.twig', [
                'user' => $user,
                'activationUrl' => $this->generateUrl('app_activate', [
                    'email' => $user->getEmail(),
                    'token' => $token,
                ], UrlGeneratorInterface::ABSOLUTE_URL),
            ]);
        }

        return $this->render('admin/user/new.html.twig', ['form' => $form]);
    }

    #[Route('/{id}/toggle', name: 'admin_user_toggle', methods: ['POST'])]
    public function toggle(#[CurrentUser] User $admin, User $user, Request $request): Response
    {
        if (!$this->isCsrfTokenValid('user_toggle_'.$user->getId(), (string) $request->request->get('_token'))) {
            throw $this->createAccessDeniedException();
        }
        if ($user->getId()->equals($admin->getId())) {
            $this->addFlash('error', 'Неможливо вимкнути власний обліковий запис.');

            return $this->redirectToRoute('admin_user_index');
        }

        $user->setEnabled(!$user->isEnabled());
        $this->audit->log(AuditAction::UserDisabled, $admin, context: ['userId' => $user->getId()->toRfc4122(), 'enabled' => $user->isEnabled()]);
        $this->em->flush();

        return $this->redirectToRoute('admin_user_index');
    }

    #[Route('/{id}/reset-2fa', name: 'admin_user_reset_2fa', methods: ['POST'])]
    public function resetTwoFactor(#[CurrentUser] User $admin, User $user, Request $request): Response
    {
        if (!$this->isCsrfTokenValid('user_reset_2fa_'.$user->getId(), (string) $request->request->get('_token'))) {
            throw $this->createAccessDeniedException();
        }

        $user->setTotpSecret(null);
        $this->audit->log(AuditAction::UserRoleChanged, $admin, context: ['userId' => $user->getId()->toRfc4122(), 'twoFactor' => 'reset']);
        $this->em->flush();
        $this->addFlash('success', 'Двофакторну автентифікацію скинуто. Користувач налаштує її під час наступного входу.');

        return $this->redirectToRoute('admin_user_index');
    }
}
