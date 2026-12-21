<?php

declare(strict_types=1);

namespace App\Form;

use Symfony\Component\Form\AbstractType;
use Symfony\Component\Form\Extension\Core\Type\FileType;
use Symfony\Component\Form\Extension\Core\Type\IntegerType;
use Symfony\Component\Form\FormBuilderInterface;
use Symfony\Component\Validator\Constraints as Assert;

/**
 * @extends AbstractType<array{file: \Symfony\Component\HttpFoundation\File\UploadedFile, startRow: int}>
 */
final class UploadJobType extends AbstractType
{
    public function buildForm(FormBuilderInterface $builder, array $options): void
    {
        $builder
            ->add('file', FileType::class, [
                'label' => 'Excel файл (.xlsx)',
                'constraints' => [
                    new Assert\NotNull(message: 'Виберіть файл.'),
                    new Assert\File(
                        maxSize: '20M',
                        extensions: ['xlsx'],
                        extensionsMessage: 'Підтримуються лише файли .xlsx.',
                    ),
                ],
            ])
            ->add('startRow', IntegerType::class, [
                'label' => 'Початковий рядок даних',
                'data' => 3,
                'constraints' => [new Assert\Range(min: 1, max: 100000)],
            ]);
    }
}
