import { describe, expect, it } from 'vitest'
import { effectiveSyncCooldown, isSyncCooling } from '../../src/core/sync-backoff-pure'
import { sourceTelemetry } from '../../electron/backend/source-health'

describe('R30 preserves source history while crossing over to the shorter cooldown policy', () => {
  const lastAttempt = '2026-12-18T00:00:00.000Z'
  const saved = '2026-12-18T06:00:00.000Z'
  it('applies the 60-minute cap to an existing longer record without migrating user data', () => {
    const until = effectiveSyncCooldown(saved, 7, lastAttempt)
    expect(until).toBe('2026-12-18T01:00:00.000Z')
    expect(isSyncCooling(until, Date.parse('2026-12-18T00:59:59.999Z'))).toBe(true)
    expect(isSyncCooling(until, Date.parse('2026-12-18T01:00:00.000Z'))).toBe(false)
    expect(sourceTelemetry({ cooldown_until: saved, consecutive_failures: 7, last_synced_at: lastAttempt }))
      .toMatchObject({ cooldownUntil: until, consecutiveFailures: 7 })
  })
  it('never lengthens a shorter cooldown or invents a replacement when recorded timeout metadata is missing', () => {
    const short = '2026-12-18T00:07:00.000Z'
    expect(effectiveSyncCooldown(short, 8, lastAttempt)).toBe(short)
    expect(effectiveSyncCooldown(saved, 8, null)).toBe(saved)
    expect(effectiveSyncCooldown(null, 8, lastAttempt)).toBeNull()
  })
})
