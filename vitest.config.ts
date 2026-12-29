import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const timingFiles = [
  'tests/r9-clustering-benchmark.test.ts',
  'tests/r11-performance.test.ts',
  'tests/r20-performance.test.ts',
  'tests/r35-performance.test.ts',
  'tests/r36-performance.test.ts',
]

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(process.cwd(), 'src'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['electron/backend/dom-parser-node.ts'],
    maxWorkers: 2,
    projects: [
      {
        extends: true,
        test: {
          name: 'perf-serial',
          include: timingFiles,
          maxWorkers: 1,
          fileParallelism: false,
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts'],
          exclude: timingFiles,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
})
