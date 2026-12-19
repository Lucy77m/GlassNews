import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/**
 * R26 聚类端到端基准 + 既有 R18–R24 压测零回归（顺序执行，禁止并发）。
 * - 先跑 R26 端到端聚题基准（写入 artifacts/r26/clustering-report.json）
 * - 再依次重跑既有 R18–R24 performance 基准（写入各自 artifacts/rNN/*.json 并断言既有预算）
 */

const runner = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url))

function run(label, files, env = {}) {
  console.log(`\n[r26-benchmark] ${label}`)
  const result = spawnSync(process.execPath, [runner, 'run', ...files], {
    env: { ...process.env, ...env },
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if ((result.status ?? 1) !== 0) {
    console.error(`[r26-benchmark] FAILED: ${label}`)
    process.exit(result.status ?? 1)
  }
}

run('R26 end-to-end clustering benchmark', ['tests/r26-clustering-e2e-benchmark.test.ts'], {
  R26_BENCHMARK: '1',
})
run('R18 performance zero-regression', ['tests/r18-performance.test.ts'], { GLASSNEWS_R18_BENCHMARK: '1' })
run('R19 performance zero-regression', ['tests/r19-performance.test.ts'], { GLASSNEWS_R19_BENCHMARK: '1' })
run('R20 performance zero-regression', ['tests/r20-performance.test.ts'], { GLASSNEWS_R20_BENCHMARK: '1' })
run('R21 performance zero-regression', ['tests/r21-performance.test.ts'], { GLASSNEWS_R21_BENCHMARK: '1' })
run('R22 performance zero-regression', ['tests/r22-performance.test.ts'], { GLASSNEWS_R22_BENCHMARK: '1' })
run('R23 performance zero-regression', ['tests/r23-performance.test.ts'], {
  GLASSNEWS_R22_BENCHMARK: '1',
  GLASSNEWS_R23_BENCHMARK: '1',
})
run('R24 performance zero-regression', ['tests/r24-performance.test.ts'], { GLASSNEWS_R24_BENCHMARK: '1' })

console.log('\n[r26-benchmark] PASS: R26 clustering benchmark + existing R18–R24 performance baselines')
