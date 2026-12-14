import type { PredictionCapsule } from '@/contracts/glassnews'

export function computeCalibration(capsules: PredictionCapsule[]) {
  const scorable = capsules.filter((item) => ['verified_true', 'verified_partial', 'verified_reversed'].includes(item.status))
  const available = scorable.filter((item) => typeof item.confidenceScore === 'number' && Number.isFinite(item.confidenceScore) && item.confidenceScore >= 0 && item.confidenceScore <= 100)
  const buckets = [
    { label: '0–49%', min: 0, max: 50 },
    { label: '50–64%', min: 50, max: 65 },
    { label: '65–74%', min: 65, max: 75 },
    { label: '75–100%', min: 75, max: 101 },
  ].map((bucket) => {
    const items = available.filter((item) => item.confidenceScore! >= bucket.min && item.confidenceScore! < bucket.max)
    const nominal = items.length ? items.reduce((sum, item) => sum + item.confidenceScore!, 0) / items.length : 0
    const score = items.reduce((sum, item) => sum + (item.status === 'verified_true' ? 100 : item.status === 'verified_partial' ? 50 : 0), 0)
    return { ...bucket, count: items.length, nominal, actual: items.length ? Math.round(score / items.length) : 0 }
  })
  return { buckets, excludedCount: scorable.length - available.length, includedCount: available.length }
}
