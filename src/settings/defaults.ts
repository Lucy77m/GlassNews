import { tr } from '@/i18n/runtime'
import { type DesktopSettingsV1 as SettingsV1 } from './schema'
import { DEFAULT_SETTINGS } from './constants'
import { sanitizeSettings } from './sanitize-settings'
import { DEFAULT_CLIPPER_BRIDGE_SETTINGS, sanitizeClipperBridgePort, type ClipperBridgeSettings } from '@/contracts/r37'

export function migrateSettings(raw: unknown): SettingsV1 {
  return sanitizeSettings(raw)
}

function stripSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecretsDeep)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/^(api_?key|secret|token|password|credential)/i.test(k)) continue
    out[k] = stripSecretsDeep(v)
  }
  return out
}

export function serializeSettingsForExport(settings: SettingsV1): string {
  const sanitized = sanitizeSettings(settings)
  const exportPayload = stripSecretsDeep({
    ...sanitized,
    sessionMemory: DEFAULT_SETTINGS.sessionMemory,
  })
  return JSON.stringify(exportPayload, null, 2)
}

export function validateSettingsImportJson(
  rawText: string,
): { ok: true; settings: SettingsV1 } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return { ok: false, error: tr('settings.invalidJsonConfig') }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: tr('settings.invalidConfigShape') }
  }
  const obj = parsed as Record<string, unknown>
  const hasKnownKey =
    obj.version === 1 ||
    'appearance' in obj ||
    'reading' in obj ||
    'translation' in obj ||
    'export' in obj ||
    'byok' in obj ||
    'sources' in obj ||
    'navigation' in obj ||
    'desktop' in obj ||
    'updates' in obj ||
    'storage' in obj ||
    'briefing' in obj ||
    'vault' in obj
  if (!hasKnownKey) {
    return { ok: false, error: tr('settings.noValidSettingsFound') }
  }
  const stripped = stripSecretsDeep(obj)
  return { ok: true, settings: migrateSettings(stripped) }
}

export { sanitizeSourceProxyModes } from './sanitize-sources'
export { DEFAULT_SPLIT_RAIL_PERCENT } from './sanitize-preferences'
export { SPLIT_RAIL_PERCENT_MIN } from './sanitize-preferences'
export { SPLIT_RAIL_PERCENT_MAX } from './sanitize-preferences'
export { sanitizeSplitRailPercent } from './sanitize-preferences'
export { UI_SCALE_MIN } from './sanitize-preferences'
export { UI_SCALE_MAX } from './sanitize-preferences'
export { UI_SCALE_STEP } from './sanitize-preferences'
export { DEFAULT_UI_SCALE } from './sanitize-preferences'
export { sanitizeUiScale } from './sanitize-preferences'
export { sanitizeSpotlightKeywords } from './sanitize-preferences'
export { sanitizeTtsSettings } from './sanitize-preferences'
export { sanitizeAutoBackupSettings } from './sanitize-preferences'
export { sanitizeSearchProviderSettings } from './sanitize-preferences'
export { sanitizeScheduleSlots } from './sanitize-preferences'
export { sanitizeSmtpSettings } from './sanitize-preferences'
export { sanitizeWebdavConfig } from './sanitize-preferences'
export { sanitizeLocalSyncSettings } from './sanitize-preferences'
export { sanitizeEmbeddingRerankSettings } from './sanitize-preferences'
export { validateEditorialKey } from './sanitize-preferences'
export { sanitizeKeymap } from './sanitize-preferences'
export { TRANSLATION_ENGINE_MIGRATION_VERSION } from './constants'
export { RSS_CATALOG_VERSION } from './constants'
export { DEFAULT_PROVIDERS } from './constants'
export { DEFAULT_SETTINGS } from './constants'
export { cloneDefaultSettings } from './constants'
export { isValidHttpUrl } from './settings-values'
export { isValidProxyUrl } from './settings-values'
export { MODEL_CATALOG_VERSION } from './sanitize-providers'
export { sanitizeSettings } from './sanitize-settings'

/** R37：读取回环剪藏设置；缺失时回落到默认关闭的 `{ enabled: false, port: 47621 }`。 */
export function resolveClipperBridgeSettings(raw: unknown): ClipperBridgeSettings {
  const bridge = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>).desktop as Record<string, unknown> | undefined
    : undefined
  const source = bridge && typeof bridge === 'object' && !Array.isArray(bridge)
    ? bridge.clipperBridge as Record<string, unknown> | undefined
    : undefined
  return {
    enabled: source?.enabled === true,
    port: sanitizeClipperBridgePort(source?.port, DEFAULT_CLIPPER_BRIDGE_SETTINGS.port),
  }
}
export { computeEffectiveMinFontPx } from './settings-format'
export { detectActivePreset } from './settings-format'
export { formatExportFilename } from './settings-format'
export { validateAccelerator } from './accelerators'
export { formatAcceleratorForDisplay } from './accelerators'
export { matchesAcceleratorEvent } from './accelerators'
export { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from './constants'
