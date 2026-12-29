import type { BurstRadarHourBucket } from '@/contracts/lifecycle'
import type { TrendBucket } from '@/contracts/progress'

const events = (hour: BurstRadarHourBucket) => hour.newCount + hour.surgingCount + hour.crossPlatformCount

/** The input is chronological. Prefer the last exact tie, even in a capped hour. */
export function peakHour(buckets: BurstRadarHourBucket[]) {
  return buckets.reduce<BurstRadarHourBucket | undefined>((peak, hour) => {
    if (!hour.intensity) return peak
    if (!peak || hour.intensity > peak.intensity ||
      (hour.intensity === peak.intensity && events(hour) >= events(peak))) return hour
    return peak
  }, undefined)
}

export function trendDay(buckets: TrendBucket[], manual: string) {
  if (manual && buckets.some(bucket => bucket.start === manual)) return manual
  return buckets.filter(bucket => bucket.observed && bucket.active > 0).at(-1)?.start ?? ''
}
