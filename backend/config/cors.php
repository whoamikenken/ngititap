<?php

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_filter([
        env('FRONTEND_URL', 'http://localhost:5173'),
        'http://127.0.0.1:5173',
    ]),

    'allowed_origins_patterns' => [
        '#^https?://[a-z0-9-]+\.lvh\.me(:\d+)?$#i',
        '#^https?://[a-z0-9-]+\.ngititap\.localhost(:\d+)?$#i',
        '#^https?://([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?ngititap\.live(:\d+)?$#i',
    ],

    'allowed_headers' => ['*'],

    'exposed_headers' => ['X-Clinic-Slug', 'X-Idempotency-Replayed'],

    'max_age' => 0,

    'supports_credentials' => true,
];
