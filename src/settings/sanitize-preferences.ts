import type { BroadsheetTtsEngine, BroadsheetTtsSettings, EditorialShortcutActionId, KeymapSettings, SearchProviderSettings, ShortcutActionId } from '@/contracts/r20'
import type { BriefingScheduleSlot, EmbeddingRerankSettings, LocalSyncSettings, SmtpSettings, WebdavSyncConfig } from '@/contracts/r21'
import type { AutoBackupCadence, AutoBackupSettings } from '@/contracts/r23'
import { asRecord } from './settings-values'
import { validateAccelerator } from './accelerators'

export const DEFAULT_SPLIT_RAIL_PERCENT = 35
export const SPLIT_RAIL_PERCENT_MIN = 26
export const SPLIT_RAIL_PERCENT_MAX = 45

export function sanitizeSplitRailPercent(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return DEFAULT_SPLIT_RAIL_PERCENT
  return Math.min(SPLIT_RAIL_PERCENT_MAX, Math.max(SPLIT_RAIL_PERCENT_MIN, Math.round(numeric)))
}

export const UI_SCALE_MIN = 90
export const UI_SCALE_MAX = 130
export const UI_SCALE_STEP = 5
export const DEFAULT_UI_SCALE = 100

/** 将界面缩放归一化到 90–130、步进 5 的合法档位。 */
export function sanitizeUiScale(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return DEFAULT_UI_SCALE
  const stepped = Math.round(numeric / UI_SCALE_STEP) * UI_SCALE_STEP
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, stepped))
}

export const MOTION_MODES = ['system', 'reduce', 'full'] as const

export function sanitizeSpotlightKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim().slice(0, 40))
        .filter(Boolean),
    ),
  ).slice(0, 100)
}

const TTS_ENGINES: readonly BroadsheetTtsEngine[] = ['system', 'local-tts', 'openai-tts', 'edge-online']

export function sanitizeTtsSettings(raw: unknown): BroadsheetTtsSettings {
  const rec = asRecord(raw)
  const rateNum = Number(rec.rate)
  const rate = Number.isFinite(rateNum)
    ? Math.min(2, Math.max(0.8, Math.round(rateNum * 10) / 10))
    : 1
  const cleanUrl = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 256) : '')
  const cleanText = (value: unknown, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  return {
    enabled: rec.enabled === true,
    engine: TTS_ENGINES.includes(rec.engine as BroadsheetTtsEngine)
      ? (rec.engine as BroadsheetTtsEngine)
      : 'system',
    rate,
    localBaseUrl: cleanUrl(rec.localBaseUrl),
    localVoice: cleanText(rec.localVoice),
    localModel: cleanText(rec.localModel),
    allowLanLocalTts: rec.allowLanLocalTts === true,
    cloudBaseUrl: cleanUrl(rec.cloudBaseUrl),
    cloudVoice: cleanText(rec.cloudVoice),
    cloudModel: cleanText(rec.cloudModel),
    edgeVoice: cleanText(rec.edgeVoice),
    edgeOnlineEnabled: rec.edgeOnlineEnabled === true,
    autoHighlight: rec.autoHighlight !== false,
    hasLocalKeyConfigured: rec.hasLocalKeyConfigured === true,
    hasCloudKeyConfigured: rec.hasCloudKeyConfigured === true,
  }
}

const AUTO_BACKUP_CADENCES: readonly AutoBackupCadence[] = ['daily', 'weekly']

export function sanitizeAutoBackupSettings(raw: unknown): AutoBackupSettings {
  const rec = asRecord(raw)
  const keepNum = Number(rec.keepCount)
  const keepCount = Number.isFinite(keepNum)
    ? Math.min(20, Math.max(3, Math.round(keepNum)))
    : 5
  const cadence = AUTO_BACKUP_CADENCES.includes(rec.cadence as AutoBackupCadence)
    ? (rec.cadence as AutoBackupCadence)
    : 'daily'
  const lastRunAt =
    typeof rec.lastRunAt === 'string' && rec.lastRunAt.trim() && !Number.isNaN(Date.parse(rec.lastRunAt))
      ? rec.lastRunAt
      : undefined
  return {
    enabled: rec.enabled === true,
    cadence,
    keepCount,
    ...(lastRunAt ? { lastRunAt } : {}),
  }
}

const SEARCH_PROVIDER_IDS = [
  'bing-news-rss',
  'google-news-rss',
  'custom-rss-template',
  'tavily',
  'brave',
  'deepseek-web',
  'custom-search-api',
] as const

export function sanitizeSearchProviderSettings(raw: unknown): SearchProviderSettings {
  const rec = asRecord(raw)
  const defaultProvider = SEARCH_PROVIDER_IDS.includes(rec.defaultProvider as (typeof SEARCH_PROVIDER_IDS)[number])
    ? (rec.defaultProvider as SearchProviderSettings['defaultProvider'])
    : 'bing-news-rss'
  return {
    defaultProvider,
    customTemplateUrl: typeof rec.customTemplateUrl === 'string' ? rec.customTemplateUrl.trim().slice(0, 512) : '',
    tavilyEnabled: rec.tavilyEnabled === true,
    braveEnabled: rec.braveEnabled === true,
    deepseekWebEnabled: rec.deepseekWebEnabled === true,
    customSearchEnabled: rec.customSearchEnabled === true,
    customSearchEndpoint: typeof rec.customSearchEndpoint === 'string' ? rec.customSearchEndpoint.trim().slice(0, 512) : '',
  }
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

export function sanitizeEmbeddingRerankSettings(raw: unknown): EmbeddingRerankSettings {
  const rec = asRecord(raw)
  const timeout = Number(rec.timeoutMs)
  return {
    enabled: rec.enabled === true,
    provider: rec.provider === 'openai' ? 'openai' : 'ollama',
    baseUrl: typeof rec.baseUrl === 'string' ? rec.baseUrl.trim().slice(0, 512) : '',
    model: typeof rec.model === 'string' ? rec.model.trim().slice(0, 120) : '',
    allowLan: rec.allowLan === true,
    timeoutMs: Number.isFinite(timeout) ? Math.min(30000, Math.max(1000, Math.round(timeout))) : 8000,
  }
}

const SHORTCUT_ACTION_IDS: readonly ShortcutActionId[] = [
  'openCopilot',
  'openPalette',
  'toggleTts',
  'nextTab',
  'closeTab',
  'toggleFind',
  'toggleSpotlight',
  'openQuickCapture',
  'cycleSplit',
]

const EDITORIAL_SHORTCUT_ACTION_IDS: readonly EditorialShortcutActionId[] = [
  'scrollToTop',
  'toggleDiscussions',
]

const EDITORIAL_NAMED_KEYS: Record<string, string> = {
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  space: 'Space',
}

export function validateEditorialKey(raw: string): string | null {
  const trimmed = String(raw ?? '').trim().slice(0, 24)
  if (!trimmed) return null
  if (/^[a-zA-Z0-9]$/.test(trimmed)) return trimmed.toUpperCase()
  return EDITORIAL_NAMED_KEYS[trimmed.toLowerCase()] ?? null
}

export function sanitizeKeymap(raw: unknown): KeymapSettings {
  const rec = asRecord(raw)
  const out: KeymapSettings = {}
  for (const id of SHORTCUT_ACTION_IDS) {
    const value = rec[id]
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim().slice(0, 80)
      if (validateAccelerator(trimmed).valid) out[id] = trimmed
    }
  }
  for (const id of EDITORIAL_SHORTCUT_ACTION_IDS) {
    const value = rec[id]
    if (typeof value === 'string' && value.trim()) {
      const normalized = validateEditorialKey(value)
      if (normalized) out[id] = normalized
    }
  }
  return out
}

export { sanitizeSiteSelectors } from './site-selectors'
