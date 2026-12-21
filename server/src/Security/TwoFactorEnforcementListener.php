<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\User;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;

/** Every interactive user must enrol TOTP before using the application. */
#[AsEventListener(event: KernelEvents::REQUEST, priority: 0)]
final class TwoFactorEnforcementListener
{
    private const array ALLOWED_ROUTES = ['app_2fa_setup', 'app_logout', '2fa_login', '2fa_login_check', 'healthz', 'readyz'];

    public function __construct(
        private readonly Security $security,
        private readonly UrlGeneratorInterface $urls,
    ) {
    }

    public function __invoke(RequestEvent $event): void
    {
        if (!$event->isMainRequest()) {
            return;
        }

        $user = $this->security->getUser();
        $route = (string) $event->getRequest()->attributes->get('_route');

        if ($user instanceof User && !$user->isTotpAuthenticationEnabled() && !\in_array($route, self::ALLOWED_ROUTES, true)
            && !str_starts_with($route, '_')) {
            $event->setResponse(new RedirectResponse($this->urls->generate('app_2fa_setup')));
        }
    }
}
