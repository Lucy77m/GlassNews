import { expect, it } from 'vitest'
import { evaluateCorpus, loadCorpus } from './helpers/r17-quality'

it('R17 real-corpus quality gate (frozen validation set)', () => {
  const report = evaluateCorpus(0.24, 48)
  const { metrics } = report.validation
  // Thresholds frozen in docs/design/r17/acceptance.md. Do not relax without product sign-off.
  expect(metrics.total).toBeGreaterThanOrEqual(600)
  expect(metrics.positives).toBeGreaterThanOrEqual(200)
  expect(metrics.precision, `precision=${(metrics.precision * 100).toFixed(2)}%`).toBeGreaterThanOrEqual(0.97)
  expect(metrics.recall, `recall=${(metrics.recall * 100).toFixed(2)}%`).toBeGreaterThanOrEqual(0.9)
  const { manifest } = loadCorpus()
  expect(manifest.changePairs.status, 'change-pair validation set is required by acceptance.md').toBe('MET')
})
