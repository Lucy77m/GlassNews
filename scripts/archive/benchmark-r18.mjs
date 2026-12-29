import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const runner = fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs', import.meta.url))
const result = spawnSync(process.execPath, [runner, 'run', 'tests/r18-performance.test.ts'], {
  env: { ...process.env, GLASSNEWS_R18_BENCHMARK: '1' },
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
