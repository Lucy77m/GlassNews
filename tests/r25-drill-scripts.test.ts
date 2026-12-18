import { expect, test } from 'vitest'
import { parseSoakArgs, soakVerdict } from '../scripts/soak-r25.mjs'

const sample = (mainRssBytes: number, rendererRssBytes: number, stabilityEvents = 0, healthSnapshots = 0) =>
  ({ mainRssBytes, rendererRssBytes, stabilityEvents, healthSnapshots })
const clean = { schemaVersion: 23, integrity: ['ok'], stabilityEvents: 500, healthSnapshots: 400 }

test('soak accepts dev, two-hour, bounded smoke and explicit packaged arguments', () => {
  expect(parseSoakArgs([])).toEqual({ durationMs: 7200000, intervalMs: 30000, warmupMs: 30000, packaged: false })
  expect(parseSoakArgs(['--hours', '2'])).toEqual(parseSoakArgs([]))
  expect(parseSoakArgs(['--minutes', '3', '--interval-sec', '15', '--packaged']))
    .toEqual({ durationMs: 180000, intervalMs: 15000, warmupMs: 30000, packaged: true })
})

test.each([
  ['--hours', '0'], ['--minutes', 'x'], ['--minutes', '1', '--hours', '2'], ['--packaged', '--packaged'],
  ['--interval-sec', '3'], ['--minutes', '1', '--interval-sec', '60'], ['--hours', '25'], ['--unsafe', '1'],
])('rejects invalid or unmeasurable soak arguments: %s %s', (...args) => {
  expect(() => parseSoakArgs(args)).toThrow()
})

test('actual steady-state endpoint windows do not overlap and a 25 percent increase passes', () => {
  const rows = [sample(50, 50), sample(51, 49), sample(60, 40), sample(62, 63), sample(59, 66), sample(55, 70)]
  const result = soakVerdict(rows, clean, 0, false)
  expect(result.medianWindow).toBe(3)
  expect(result.baselineRssBytes).toBe(100)
  expect(result.endRssBytes).toBe(125)
  expect(result.steadyGrowth).toBe(0.25)
  expect(result.passed).toBe(true)
})

test('a leak, an overfull diagnostics table, corruption, sentinel or nonzero exit remains a failure', () => {
  const result = soakVerdict([
    sample(40, 60), sample(60, 70, 501, 401),
  ], { schemaVersion: 22, integrity: ['bad row'], stabilityEvents: 480, healthSnapshots: 390 }, 2, true)
  expect(result.checks).toEqual({
    gracefulExit: false,
    sentinelCleared: false,
    rssWithin25Percent: false,
    stabilityWithin500: false,
    snapshotsWithin400: false,
    sqlite23: false,
    databaseIntegrity: false,
  })
  expect(result.passed).toBe(false)
})

test.each([
  [], [sample(10, 20)], [sample(0, 0), sample(10, 20)],
])('never passes on missing measurements', (...rows) => {
  expect(() => soakVerdict(rows, clean, 0, false)).toThrow()
})
