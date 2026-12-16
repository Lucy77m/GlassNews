import { getPaperPalette } from '@/styles/palette'
import type { DesktopSettingsV1 as SettingsV1 } from './schema'
import { resolveUiLocale } from '@/i18n/types'
import { detectSystemLocale, htmlLangForLocale } from '@/i18n'

export type DocumentLike = {
  documentElement: {
    dataset: Record<string, string | undefined>
    lang?: string
    style: {
      getPropertyValue?: (name: string) => string
      setProperty: (name: string, value: string) => void
    }
  }
}

export function applySettingsToDocument(
  settings: SettingsV1,
  doc: DocumentLike | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) return
  const root = doc.documentElement
  const preference = settings.appearance.language
  const locale = resolveUiLocale(preference, detectSystemLocale())
  const paperTheme = settings.appearance.paperTheme
  const dataset = {
    paper: paperTheme,
    fontSans: settings.appearance.sansFont,
    fontSerif: settings.appearance.serifFont,
    density: settings.appearance.density,
    motion: settings.motion.mode,
    locale,
  }
  for (const [name, value] of Object.entries(dataset)) {
    if (root.dataset[name] !== value) root.dataset[name] = value
  }
  const htmlLang = htmlLangForLocale(locale)
  if (root.lang !== htmlLang) root.lang = htmlLang
  const styles = {
    '--font-scale': String(settings.appearance.fontScale),
    '--leading-body': String(settings.appearance.bodyLeading),
    '--measure-body': String(settings.appearance.measureCh) + 'ch',
    '--glass-surface': getPaperPalette(paperTheme).sheet,
  }
  for (const [name, value] of Object.entries(styles)) {
    if (root.style.getPropertyValue?.(name) !== value) root.style.setProperty(name, value)
  }
}

export function applyPreviewAppearance(
  base: SettingsV1,
  override: Partial<SettingsV1['appearance']>,
  doc: DocumentLike | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  applySettingsToDocument(
    {
      ...base,
      appearance: {
        ...base.appearance,
        ...override,
      },
    },
    doc,
  )
}
