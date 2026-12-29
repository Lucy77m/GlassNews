import { expect, it } from 'vitest'
import { peakHour, trendDay } from '../src/views/pulse/pulse-heat-summary'
import type { TrendBucket } from '../src/contracts/progress'

const hour = (intensity: number, newCount = 0, surgingCount = 0, crossPlatformCount = 0) =>
  ({ hourIso: '', hourLabel: '', intensity, newCount, surgingCount, crossPlatformCount })

it('selects the largest intensity and omits the conclusion when empty', () => {
  const high = hour(90, 3)
  expect(peakHour([high, hour(70, 4)])).toBe(high)
  expect(peakHour([hour(0), hour(0)])).toBeUndefined()
})

it('breaks capped ties by the combined counts and then by time', () => {
  const latest = hour(100, 1, 4, 6)
  expect(peakHour([hour(100, 11), hour(100, 9), latest, hour(100, 10)])).toBe(latest)
})

it('starts on the last day with coverage and activity and keeps manual selections', () => {
  const days = [1, 3, 0, 5].map((active, i) => ({ start: String(i), observed: i !== 3, active } as TrendBucket))
  expect(trendDay(days, '')).toBe('1')
  expect(trendDay(days, '2')).toBe('2')
  expect(trendDay(days, 'expired')).toBe('1')
})
