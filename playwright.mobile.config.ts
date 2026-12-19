import { randomInt, randomUUID, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'

// Pick a per-run loopback port, refuse reuse, then prove which source tree launched the server.
process.env.GN_MOBILE_E2E_PORT ??= String(randomInt(42_000, 49_999))
process.env.GN_MOBILE_E2E_RUN ??= randomUUID()
const port = Number(process.env.GN_MOBILE_E2E_PORT)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid mobile E2E port')
const MOBILE_DEV_ORIGIN = 'http://127.0.0.1:' + port
const stamp = createHash('sha256').update(readFileSync(resolve('mobile/main.tsx'))).update(readFileSync(resolve('src/mobile/MobileApp.tsx'))).update(readFileSync(resolve('pnpm-lock.yaml'))).digest('hex')

export default defineConfig({
  testDir: './e2e',
  testMatch: ['mobile-a1.spec.ts', 'mobile-a2.spec.ts', 'mobile-a3.spec.ts', 'mobile-a4.spec.ts', 'mobile-a5-ui.spec.ts'],
  globalSetup: './e2e/mobile-verify-server.ts',
  metadata: { mobileE2eStamp: stamp, mobileE2eOrigin: MOBILE_DEV_ORIGIN },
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
    command: 'node e2e/start-mobile-e2e-server.mjs',
    url: MOBILE_DEV_ORIGIN + '/__glassnews_e2e_run',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
