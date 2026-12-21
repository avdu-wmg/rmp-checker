<?php

declare(strict_types=1);

namespace App\Twig;

use Endroid\QrCode\Builder\Builder;
use Twig\Attribute\AsTwigFunction;

final class QrCodeExtension
{
    /** Renders the otpauth:// URI as an inline PNG, so the secret never leaves the page. */
    #[AsTwigFunction('qr_code_data_uri')]
    public function dataUri(string $content): string
    {
        return (new Builder(data: $content, size: 220, margin: 8))->build()->getDataUri();
    }
}
