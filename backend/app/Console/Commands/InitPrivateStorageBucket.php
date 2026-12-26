<?php

declare(strict_types=1);

namespace App\Console\Commands;

use Aws\S3\Exception\S3Exception;
use Aws\S3\S3Client;
use Illuminate\Console\Command;

class InitPrivateStorageBucket extends Command
{
    protected $signature = 'storage:init-private-bucket';

    protected $description = 'Ensure the private S3/MinIO bucket for clinical media and consent PDFs exists.';

    public function handle(): int
    {
        $config = config('filesystems.disks.s3');
        $bucket = (string) ($config['bucket'] ?? '');

        if ($bucket === '') {
            $this->error('AWS_BUCKET is not configured.');

            return self::FAILURE;
        }

        $client = new S3Client([
            'version' => 'latest',
            'region' => $config['region'] ?? 'ap-southeast-1',
            'endpoint' => $config['endpoint'] ?? null,
            'use_path_style_endpoint' => (bool) ($config['use_path_style_endpoint'] ?? false),
            'credentials' => [
                'key' => (string) ($config['key'] ?? ''),
                'secret' => (string) ($config['secret'] ?? ''),
            ],
        ]);

        try {
            if ($client->doesBucketExistV2($bucket)) {
                $this->info("Private bucket [{$bucket}] already exists.");

                return self::SUCCESS;
            }

            $client->createBucket(['Bucket' => $bucket]);
            $this->info("Created private bucket [{$bucket}].");

            return self::SUCCESS;
        } catch (S3Exception $e) {
            $this->error("Failed to initialize bucket [{$bucket}]: {$e->getAwsErrorMessage()}");

            return self::FAILURE;
        }
    }
}
