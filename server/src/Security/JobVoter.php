<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\Job;
use App\Entity\User;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Authorization\Voter\Vote;
use Symfony\Component\Security\Core\Authorization\Voter\Voter;

/**
 * Operators see and control only their own jobs; administrators see all jobs
 * but cannot start them, because registry queries must run under the owner's account.
 *
 * @extends Voter<string, Job>
 */
final class JobVoter extends Voter
{
    public const string VIEW = 'JOB_VIEW';
    public const string CONTROL = 'JOB_CONTROL';
    public const string DELETE = 'JOB_DELETE';

    protected function supports(string $attribute, mixed $subject): bool
    {
        return $subject instanceof Job && \in_array($attribute, [self::VIEW, self::CONTROL, self::DELETE], true);
    }

    protected function voteOnAttribute(string $attribute, mixed $subject, TokenInterface $token, ?Vote $vote = null): bool
    {
        $user = $token->getUser();
        if (!$user instanceof User || !$user->isEnabled()) {
            return false;
        }

        $isOwner = $subject->getOwner()->getId()->equals($user->getId());

        return match ($attribute) {
            self::VIEW, self::DELETE => $isOwner || $user->isAdmin(),
            self::CONTROL => $isOwner,
            default => false,
        };
    }
}
