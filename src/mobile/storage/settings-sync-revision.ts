import type { MobileKvRow, MobileSettings } from './schema'

export type SettingsSyncRevision = { updatedAt: string; deviceId?: string }
const key = 'mobile_sync_settings_revision'
const unversioned = '1970-01-01T00:00:00.000Z'

/** Single whitelist for both change detection and the public sync payload. */
export function settingsSyncSubset(s: MobileSettings): Record<string, unknown> {
  return { paperTheme:s.paperTheme, locale:s.locale, fontScale:s.fontScale, retentionDays:s.retentionDays,
    defaultTranslationTarget:s.defaultTranslationTarget, mutedKeywords:[...s.mutedKeywords],
    spotlightKeywords:[...s.spotlightKeywords], ttsRate:s.ttsRate, podcastRate:s.podcastRate }
}

/** Commit these rows together in the same existing KV store/transaction. The private
 * revision isn't part of the settings object, the backup, or the public sync format. */
export function settingsKvWrites(current: MobileSettings,next: MobileSettings,from?: SettingsSyncRevision): MobileKvRow[] {
  const now = new Date().toISOString()
  const rows: MobileKvRow[] = [{key:'mobile_settings',value:JSON.stringify(next),updated_at:now}]
  if (from || JSON.stringify(settingsSyncSubset(current)) !== JSON.stringify(settingsSyncSubset(next))) {
    const stamp = from && Number.isFinite(Date.parse(from.updatedAt)) ? from : {updatedAt:now}
    rows.push({key,value:JSON.stringify(stamp),updated_at:now})
  }
  return rows
}

export async function readSettingsRevision(repo: {getKv(k:string):Promise<string|null>}): Promise<SettingsSyncRevision> {
  const raw = await repo.getKv(key)
  if (raw) try {
    const r = JSON.parse(raw)
    if (r && typeof r.updatedAt === 'string' && Number.isFinite(Date.parse(r.updatedAt))) {
      return {updatedAt:r.updatedAt,...(typeof r.deviceId === 'string' && r.deviceId ? {deviceId:r.deviceId}:{})}
    }
  } catch { /* Legacy/missing metadata cannot assert a recent edit. */ }
  return {updatedAt:unversioned}
}
