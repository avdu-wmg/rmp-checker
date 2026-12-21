<?php

declare(strict_types=1);

namespace App\Service;

final class TokenGenerator
{
    /** Human-typeable pairing code, e.g. "K7QF-2MXD". Ambiguous characters are excluded. */
    public function pairingCode(): string
    {
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        $code = '';
        for ($i = 0; $i < 8; ++$i) {
            $code .= $alphabet[random_int(0, \strlen($alphabet) - 1)];
        }

        return substr($code, 0, 4).'-'.substr($code, 4);
    }

    /** @param int<16, max> $bytes */
    public function secret(int $bytes = 32): string
    {
        return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
    }

    public function hash(string $value): string
    {
        return hash('sha256', strtoupper(trim($value)));
    }

    public function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }
}
