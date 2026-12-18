import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/r24-quality.gate.ts'],
    testTimeout: 120_000,
  },
})
