<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

/** TLS ends at the ingress, so scheme and client IP come from X-Forwarded-* headers. */
final class ReverseProxyTest extends WebTestCase
{
    public function testForwardedHeadersOfTrustedProxyAreUsed(): void
    {
        $client = self::createClient();
        $client->request('GET', '/', server: $this->forwardedFrom('10.1.2.3'));

        self::assertResponseRedirects('https://rmp-checker.test/login');
        self::assertSame('203.0.113.7', $client->getRequest()->getClientIp());
    }

    public function testForwardedHeadersOfOtherClientsAreIgnored(): void
    {
        $client = self::createClient();
        $client->request('GET', '/', server: $this->forwardedFrom('198.51.100.1'));

        self::assertResponseRedirects('http://rmp-checker.test/login');
        self::assertSame('198.51.100.1', $client->getRequest()->getClientIp());
    }

    public function testUnknownHostIsRejected(): void
    {
        $client = self::createClient();
        $client->request('GET', '/healthz', server: ['HTTP_HOST' => 'evil.example']);

        self::assertResponseStatusCodeSame(400);
    }

    public function testProbesMayUseLocalhost(): void
    {
        $client = self::createClient();
        $client->request('GET', '/healthz', server: ['HTTP_HOST' => 'localhost']);

        self::assertResponseIsSuccessful();
    }

    /** @return array<string, string> */
    private function forwardedFrom(string $remoteAddress): array
    {
        return [
            'REMOTE_ADDR' => $remoteAddress,
            'HTTP_HOST' => 'rmp-checker.test',
            'HTTP_X_FORWARDED_FOR' => '203.0.113.7',
            'HTTP_X_FORWARDED_PROTO' => 'https',
            'HTTP_X_FORWARDED_PORT' => '443',
        ];
    }
}
