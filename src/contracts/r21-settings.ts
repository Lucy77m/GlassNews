import type {
  BriefingScheduleSlot,
  LocalSyncSettings,
  SmtpSettings,
  WebdavSyncConfig,
} from './r21'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const CLOCK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function sanitizeScheduleSlots(raw: unknown): BriefingScheduleSlot[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: BriefingScheduleSlot[] = []
  for (const item of raw) {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 48) : ''
    const time = typeof rec.time === 'string' ? rec.time.trim() : ''
    if (!id || seen.has(id) || !CLOCK_TIME_RE.test(time)) continue
    seen.add(id)
    const daysRaw = Array.isArray(rec.days) ? rec.days : [0, 1, 2, 3, 4, 5, 6]
    const days = Array.from(
      new Set(
        daysRaw
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
      ),
    ).sort((a, b) => a - b)
    out.push({
      id,
      time,
      enabled: rec.enabled !== false,
      kind: rec.kind === 'weekly' ? 'weekly' : 'briefing',
      days: days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6],
      emailEnabled: rec.emailEnabled === true,
    })
    if (out.length >= 24) break
  }
  return out
}

export function sanitizeSmtpSettings(raw: unknown): SmtpSettings {
  const rec = asRecord(raw)
  const portNum = Number(rec.port)
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 587
  const to = Array.isArray(rec.to)
    ? Array.from(
        new Set(
          rec.to
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim().slice(0, 254))
            .filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
        ),
      ).slice(0, 20)
    : []
  return {
    enabled: rec.enabled === true,
    host: typeof rec.host === 'string' ? rec.host.trim().slice(0, 253) : '',
    port,
    security: rec.security === 'starttls' ? 'starttls' : 'tls',
    username: typeof rec.username === 'string' ? rec.username.trim().slice(0, 254) : '',
    from: typeof rec.from === 'string' ? rec.from.trim().slice(0, 254) : '',
    to,
    subjectPrefix: typeof rec.subjectPrefix === 'string' ? rec.subjectPrefix.trim().slice(0, 60) : '[GlassNews]',
    hasPasswordConfigured: rec.hasPasswordConfigured === true,
  }
}

export function sanitizeWebdavConfig(raw: unknown): WebdavSyncConfig {
  const rec = asRecord(raw)
  return {
    url: typeof rec.url === 'string' ? rec.url.trim().slice(0, 512) : '',
    username: typeof rec.username === 'string' ? rec.username.trim().slice(0, 128) : '',
    remotePath: typeof rec.remotePath === 'string' ? rec.remotePath.trim().slice(0, 256) : '/glassnews-sync',
    allowLanSelfHosted: rec.allowLanSelfHosted === true,
    hasSecretConfigured: rec.hasSecretConfigured === true,
  }
}

export function sanitizeLocalSyncSettings(raw: unknown): LocalSyncSettings {
  const rec = asRecord(raw)
  return {
    enabled: rec.enabled === true,
    mode: rec.mode === 'webdav' ? 'webdav' : 'folder',
    folderPath: typeof rec.folderPath === 'string' ? rec.folderPath.trim().slice(0, 512) : '',
    webdav: sanitizeWebdavConfig(rec.webdav),
    passphraseProtected: rec.passphraseProtected === true,
    hasPassphraseConfigured: rec.hasPassphraseConfigured === true,
    deviceName: typeof rec.deviceName === 'string' ? rec.deviceName.trim().slice(0, 80) : '',
  }
}
