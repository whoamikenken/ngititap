import { defineConfig, devices } from '@playwright/test'

const rawRootDomain = process.env.PLAYWRIGHT_ROOT_DOMAIN?.trim() ?? ''
const rootDomain = rawRootDomain
  .replace(/^https?:\/\//i, '')
  .replace(/\/+$/, '')
  .replace(/^\.+/, '')

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ??
  (rootDomain ? `https://smilecare.${rootDomain}` : 'http://localhost:5173')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 1024 },
        ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
      },
    },
  ],
})
