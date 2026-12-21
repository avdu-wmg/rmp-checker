<?php

declare(strict_types=1);

namespace App\Security;

use App\Repository\AgentDeviceRepository;
use App\Service\TokenGenerator;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAuthenticationException;
use Symfony\Component\Security\Http\Authenticator\AbstractAuthenticator;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;
use Symfony\Component\Security\Http\Authenticator\Passport\Passport;
use Symfony\Component\Security\Http\Authenticator\Passport\SelfValidatingPassport;

/** Authenticates browser agents by their bearer token (agent API firewall). */
final class AgentAuthenticator extends AbstractAuthenticator
{
    public function __construct(
        private readonly AgentDeviceRepository $agents,
        private readonly TokenGenerator $tokens,
    ) {
    }

    public function supports(Request $request): bool
    {
        return str_starts_with((string) $request->headers->get('Authorization'), 'Bearer ');
    }

    public function authenticate(Request $request): Passport
    {
        $token = substr((string) $request->headers->get('Authorization'), 7);
        if ('' === $token) {
            throw new CustomUserMessageAuthenticationException('Missing token.');
        }

        $hash = $this->tokens->hashToken($token);

        return new SelfValidatingPassport(new UserBadge($hash, function (string $hash): AgentUser {
            $agent = $this->agents->findActiveByTokenHash($hash);
            if (null === $agent || !$agent->getOwner()->isEnabled()) {
                throw new CustomUserMessageAuthenticationException('Unknown or revoked agent.');
            }

            return new AgentUser($agent);
        }));
    }

    public function onAuthenticationSuccess(Request $request, TokenInterface $token, string $firewallName): ?Response
    {
        return null;
    }

    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): Response
    {
        return new JsonResponse(['error' => 'unauthorized', 'message' => $exception->getMessageKey()], Response::HTTP_UNAUTHORIZED);
    }
}
