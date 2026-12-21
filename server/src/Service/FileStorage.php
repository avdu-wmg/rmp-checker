<?php

declare(strict_types=1);

namespace App\Service;

use League\Flysystem\FilesystemOperator;
use Symfony\Component\Uid\Uuid;

/**
 * Wraps the S3-compatible bucket that holds uploaded and generated XLSX files.
 * Files are copied to a local temp path for processing because ZipArchive needs one.
 */
final class FileStorage
{
    public function __construct(private readonly FilesystemOperator $jobsStorage)
    {
    }

    public function storeUpload(Uuid $jobId, string $localPath): string
    {
        $key = \sprintf('jobs/%s/input.xlsx', $jobId->toRfc4122());
        $this->putFile($key, $localPath);

        return $key;
    }

    public function storeResult(Uuid $jobId, string $localPath): string
    {
        $key = \sprintf('jobs/%s/result.xlsx', $jobId->toRfc4122());
        $this->putFile($key, $localPath);

        return $key;
    }

    /** @return resource */
    public function readStream(string $key)
    {
        return $this->jobsStorage->readStream($key);
    }

    public function downloadToTemp(string $key): string
    {
        $path = $this->tempPath();
        $target = fopen($path, 'w');
        if (false === $target) {
            throw new \RuntimeException('Cannot create temp file.');
        }

        $source = $this->jobsStorage->readStream($key);
        stream_copy_to_stream($source, $target);
        fclose($source);
        fclose($target);

        return $path;
    }

    public function deleteJobFiles(Uuid $jobId): void
    {
        $this->jobsStorage->deleteDirectory(\sprintf('jobs/%s', $jobId->toRfc4122()));
    }

    public function tempPath(): string
    {
        return tempnam(sys_get_temp_dir(), 'rmp_') ?: throw new \RuntimeException('Cannot create temp file.');
    }

    private function putFile(string $key, string $localPath): void
    {
        $stream = fopen($localPath, 'r');
        if (false === $stream) {
            throw new \RuntimeException('Cannot read uploaded file.');
        }

        try {
            $this->jobsStorage->writeStream($key, $stream);
        } finally {
            if (\is_resource($stream)) {
                fclose($stream);
            }
        }
    }
}
