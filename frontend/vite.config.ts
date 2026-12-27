import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const useTunnelHttps = env.VITE_TUNNEL_HTTPS === 'true' || process.env.VITE_TUNNEL_HTTPS === 'true'

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        devOptions: {
          enabled: true,
        },
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'NgitiTap Dental Practice Management',
          short_name: 'NgitiTap',
          description: 'Cloud-first, offline-resilient multi-tenant dental clinic management PWA.',
          theme_color: '#0f172a',
          background_color: '#f8fafc',
          display: 'standalone',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          // Precache only static app-shell assets; NEVER cache authenticated /api/v1/* clinical data
          // or short-lived signed S3/MinIO clinical media / sealed consent PDF URLs.
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url }) => {
                const hasSignedParams =
                  url.searchParams.has('X-Amz-Signature') ||
                  url.searchParams.has('X-Amz-Algorithm') ||
                  url.searchParams.has('X-Amz-Credential') ||
                  url.searchParams.has('Signature')
                const isPrivateStoragePath =
                  url.pathname.includes('/ngititap-private/') ||
                  (url.pathname.includes('/clinics/') && url.pathname.includes('/patients/'))
                const isS3StorageHost =
                  url.port === '9000' ||
                  url.hostname.endsWith('.amazonaws.com') ||
                  url.hostname.endsWith('.r2.cloudflarestorage.com')

                return hasSignedParams || isPrivateStoragePath || isS3StorageHost
              },
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//,
              },
              {
                name: 'vendor-query',
                test: /node_modules\/@tanstack\//,
              },
              {
                name: 'vendor-dexie',
                test: /node_modules\/dexie\//,
              },
              {
                name: 'vendor-icons',
                test: /node_modules\/lucide-react\//,
              },
            ],
          },
        },
      },
    },
    server: {
      host: true,
      port: 5173,
      allowedHosts: true,
      ...(useTunnelHttps ? { hmr: { clientPort: 443 } } : {}),
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: false,
        },
      },
    },
  }
})
