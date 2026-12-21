<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Scheb\TwoFactorBundle\Security\TwoFactor\Provider\Totp\TotpAuthenticatorInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/**
 * Mandatory TOTP enrolment. TwoFactorEnforcementListener redirects here until the user
 * confirms a code from their authenticator app.
 */
final class TwoFactorSetupController extends AbstractController
{
    #[Route('/account/two-factor', name: 'app_2fa_setup', methods: ['GET', 'POST'])]
    public function setup(
        #[CurrentUser] User $user,
        Request $request,
        TotpAuthenticatorInterface $totp,
        EntityManagerInterface $em,
    ): Response {
        if ($user->isTotpAuthenticationEnabled()) {
            return $this->redirectToRoute('app_dashboard');
        }

        $session = $request->getSession();
        $secret = $session->get('pending_totp_secret') ?? $totp->generateSecret();
        $session->set('pending_totp_secret', $secret);

        $candidate = clone $user;
        $candidate->setTotpSecret($secret);

        if ($request->isMethod('POST')) {
            if ($this->isCsrfTokenValid('2fa_setup', (string) $request->request->get('_token'))
                && $totp->checkCode($candidate, (string) $request->request->get('code'))) {
                $user->setTotpSecret($secret);
                $session->remove('pending_totp_secret');
                $em->flush();
                $this->addFlash('success', 'Двофакторну автентифікацію увімкнено.');

                return $this->redirectToRoute('app_dashboard');
            }

            $this->addFlash('error', 'Невірний код. Спробуйте ще раз.');
        }

        return $this->render('security/2fa_setup.html.twig', [
            'secret' => $secret,
            'otpauthUri' => $totp->getQRContent($candidate),
        ]);
    }
}
