<?php

declare(strict_types=1);

namespace App\Security;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Rejects outdated agents with 426 so a registry layout change can be rolled out
 * by bumping AGENT_MIN_VERSION instead of hoping everyone reloads the extension.
 */
#[AsEventListener(event: KernelEvents::REQUEST, priority: 20)]
final class AgentVersionListener
{
    public function __construct(
        #[Autowire('%env(AGENT_MIN_VERSION)%')]
        private readonly string $minVersion,
    ) {
    }

    public function __invoke(RequestEvent $event): void
    {
        $request = $event->getRequest();
        if (!$event->isMainRequest() || !str_starts_with($request->getPathInfo(), '/api/agent/')) {
            return;
        }

        // An outdated agent must still be able to give up its token.
        if ('/api/agent/revoke' === $request->getPathInfo()) {
            return;
        }

        $version = (string) $request->headers->get('X-Agent-Version', '0.0.0');
        if (version_compare($version, $this->minVersion, '<')) {
            $event->setResponse(new JsonResponse([
                'error' => 'agent_outdated',
                'minVersion' => $this->minVersion,
                'message' => 'Оновіть розширення-агент до версії '.$this->minVersion.' або новішої.',
            ], 426));
        }
    }
}
