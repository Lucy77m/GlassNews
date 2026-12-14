import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * 实网验收专用配置：只跑 `scripts/verify-ai-providers.ts`。
 * 与常规 `vitest run`（tests/**\/*.test.ts）完全隔离，避免把实网调用混进 CI 单测。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(process.cwd(), 'src'),
    },
  },
  test: {
    environment: 'node',
    include: ['scripts/verify-ai-providers.ts'],
    testTimeout: 180_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
