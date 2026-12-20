import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// Pin complete sources from 33a871f, including fixtures, thresholds and assertions.
const baseline = {
  'tests/r9-clustering-benchmark.test.ts': 'b126274a97ab966cdbffd7482fb2c9f15496514eb69694dba34d17a13ced2590',
  'tests/r11-performance.test.ts': '559293f8177b35fd8a548eef573c5e60d6f625454d994b3d9922663d91faf660',
  'tests/r20-performance.test.ts': '2b476c584cd5b6368a479950fa1e52cfb56d9bc7985f2c732075dd677a64c805',
}

for (const [file, digest] of Object.entries(baseline)) {
  test('preserves timing contract in ' + file, () => {
    const source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
    expect(createHash('sha256').update(source).digest('hex')).toBe(digest)
  })
}
