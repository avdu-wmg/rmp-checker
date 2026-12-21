<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Entity\User;
use App\Enum\AuditAction;
use App\Service\AuditLogger;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Security\Http\Event\LoginFailureEvent;
use Symfony\Component\Security\Http\Event\LoginSuccessEvent;

final class LoginAuditListener
{
    public function __construct(
        private readonly AuditLogger $audit,
        private readonly EntityManagerInterface $em,
    ) {
    }

    #[AsEventListener]
    public function onLoginSuccess(LoginSuccessEvent $event): void
    {
        $user = $event->getUser();
        if (!$user instanceof User) {
            return; // agents authenticate on every request; not audited here
        }

        $user->markLoggedIn(new \DateTimeImmutable());
        $this->audit->log(AuditAction::Login, $user);
        $this->em->flush();
    }

    #[AsEventListener]
    public function onLoginFailure(LoginFailureEvent $event): void
    {
        if ('main' !== $event->getFirewallName()) {
            return;
        }

        $this->audit->log(AuditAction::LoginFailed, context: [
            'username' => mb_substr((string) $event->getRequest()->request->get('_username'), 0, 180),
        ]);
        $this->em->flush();
    }
}
