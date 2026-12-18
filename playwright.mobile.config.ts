import { defineConfig } from '@playwright/test'

const MOBILE_DEV_ORIGIN = ['http:', '', '127.0.0.1:5174'].join('/')

export default defineConfig({
  testDir: './e2e',
  testMatch: ['mobile-a1.spec.ts', 'mobile-a2.spec.ts', 'mobile-a3.spec.ts', 'mobile-a4.spec.ts'],
  timeout: 40_000,
  outputDir: 'artifacts/playwright-mobile',
  workers: 1,
  use: {
    baseURL: MOBILE_DEV_ORIGIN,
    channel: process.env.CI ? undefined : 'chrome',
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.mobile.config.ts --host 127.0.0.1 --port 5174 --strictPort',
    url: MOBILE_DEV_ORIGIN,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
