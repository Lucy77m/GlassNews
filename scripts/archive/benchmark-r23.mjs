import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const runner = fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs', import.meta.url))

function run(files) {
  const result = spawnSync(process.execPath, [runner, 'run', ...files], {
    env: { ...process.env, GLASSNEWS_R22_BENCHMARK: '1', GLASSNEWS_R23_BENCHMARK: '1' },
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1)
}

// 先跑 R22 基准产出 19 项零回归基线，再跑 R23 基准（读取该基线校验并落盘 benchmark-r23.json）。
run(['tests/r22-performance.test.ts'])
run(['tests/r23-performance.test.ts'])
