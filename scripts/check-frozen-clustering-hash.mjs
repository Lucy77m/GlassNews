#!/usr/bin/env node
/**
 * R24 W6 · 聚类冻结哈希只读校验（CI 化门禁，纯 Node 内置模块）。
 *
 * 与 tests/r24-quality.gate.ts 使用同一组常量，确保冻结 R17 600 对验证集
 * 与 R24 跨语数据集的 SHA256SUMS 未被篡改。任何不一致立即 FAIL。
 * 退出码：0 = 全部一致；1 = 检出不匹配或文件缺失。
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const sha = (buf) => createHash('sha256').update(buf).digest('hex')

// 与 tests/r24-quality.gate.ts 完全一致的冻结基线
const FROZEN_R17_PAIRS_SHA256 = '8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27'
const FROZEN_R17_ITEMS_LF_SHA256 = 'e17eb4da2c25eb226ae3d6a3ad4f69b0547289d9b9a2e9e1660014e9bab9fa5b'
const R24_SHA256SUMS_SHA256 = '1703808707fc469974fdbd0a2f4b30b5e02284dce76bf16e2485e58fabf031c6'

const checks = [
  {
    label: 'R17 冻结 600 对 aggregation-pairs.json',
    path: join(root, 'tests/fixtures/r17-corpus/aggregation-pairs.json'),
    expect: FROZEN_R17_PAIRS_SHA256,
    transform: (s) => s.replace(/\r\n/g, '\n'),
  },
  {
    label: 'R17 冻结 items.json',
    path: join(root, 'tests/fixtures/r17-corpus/items.json'),
    expect: FROZEN_R17_ITEMS_LF_SHA256,
    transform: (s) => s.replace(/\r\n/g, '\n'),
  },
  {
    label: 'R24 跨语数据集 SHA256SUMS',
    path: join(root, 'tests/fixtures/r24-xlingual/SHA256SUMS'),
    expect: R24_SHA256SUMS_SHA256,
    transform: (s) => s,
  },
]

let failed = 0
for (const c of checks) {
  if (!existsSync(c.path)) {
    console.error(`[frozen-hash] MISSING ${c.label}: ${c.path}`)
    failed++
    continue
  }
  const actual = sha(c.transform(readFileSync(c.path, 'utf8')))
  if (actual !== c.expect) {
    console.error(`[frozen-hash] FAIL ${c.label}\n  expected ${c.expect}\n  actual   ${actual}`)
    failed++
  } else {
    console.log(`[frozen-hash] OK ${c.label}`)
  }
}

if (failed) {
  console.error(`[frozen-hash] ${failed} check(s) failed`)
  process.exit(1)
}
console.log('[frozen-hash] all frozen clustering hashes intact')
