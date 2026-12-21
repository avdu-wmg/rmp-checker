<?php

declare(strict_types=1);

namespace App\Form;

use Symfony\Component\Form\AbstractType;
use Symfony\Component\Form\Extension\Core\Type\IntegerType;
use Symfony\Component\Form\FormBuilderInterface;
use Symfony\Component\Validator\Constraints as Assert;

/**
 * @extends AbstractType<array{agentDelayMs: int}>
 */
final class AccountSettingsType extends AbstractType
{
    public function buildForm(FormBuilderInterface $builder, array $options): void
    {
        $builder->add('agentDelayMs', IntegerType::class, [
            'label' => 'Затримка між рядками, мс',
            'help' => 'Пауза агента після кожного рядка, щоб не створювати пікове навантаження на реєстр.',
            'constraints' => [new Assert\Range(min: 0, max: 10000)],
        ]);
    }
}
