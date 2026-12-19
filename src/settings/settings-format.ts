import { READING_PRESETS, type ReadingPresetId, type DesktopSettingsV1 as SettingsV1 } from './schema'
import { DEFAULT_SETTINGS } from './constants'

export function computeEffectiveMinFontPx(fontScale: number): number {
  const safeScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1
  return Math.max(12, Math.round(12 * safeScale * 10) / 10)
}

export function detectActivePreset(appearance: SettingsV1['appearance']): ReadingPresetId | null {
  for (const preset of READING_PRESETS) {
    const p = preset.patch
    if (
      appearance.sansFont === p.sansFont &&
      appearance.serifFont === p.serifFont &&
      appearance.fontScale === p.fontScale &&
      appearance.bodyLeading === p.bodyLeading &&
      appearance.measureCh === p.measureCh &&
      appearance.density === p.density
    ) {
      return preset.id
    }
  }
  return null
}

export function formatExportFilename(
  template: string,
  ctx: { id: string; domain: string; ext: 'png' | 'md'; date?: Date },
): string {
  const now = ctx.date ?? new Date()
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const dateStr = `${yyyy}-${mm}-${dd}`
  const safeTemplate = template.trim() || DEFAULT_SETTINGS.export.filenameTemplate
  const replaced = safeTemplate
    .replaceAll('{id}', ctx.id)
    .replaceAll('{domain}', ctx.domain)
    .replaceAll('{date}', dateStr)
    .replaceAll('{format}', ctx.ext)

  const sanitized = replaced
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')

  const stem = sanitized || `${ctx.id}-glassnews`
  const lower = stem.toLowerCase()
  const suffix = `.${ctx.ext}`
  return lower.endsWith(suffix) ? stem : `${stem}${suffix}`
}
