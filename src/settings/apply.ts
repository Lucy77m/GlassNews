import { resolveDeskPaper } from './desk-paper'
import { DESK_PAPERS } from '@/styles/desk-papers'
import { getPaperPalette, getPaperTheme, PAPER_THEME_IDS, type PaperThemeId } from '@/styles/palette'
import type { DesktopSettingsV1 as SettingsV1 } from './schema'
import { resolveUiLocale } from '@/i18n/types'
import { detectSystemLocale, htmlLangForLocale } from '@/i18n'

export type DocumentLike = {
  documentElement: {
    dataset: Record<string, string | undefined>
    lang?: string
    classList?: {
      toggle: (name: string, force?: boolean) => void
      contains?: (name: string) => boolean
    }
    style: {
      getPropertyValue?: (name: string) => string
      setProperty: (name: string, value: string) => void
    }
  }
}

export function detectSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches === true
  } catch {
    return false
  }
}

/** 根据 followSystemDark / preferredLightTheme 计算当前生效纸面。 */
export function resolveEffectivePaperTheme(
  settings: Pick<SettingsV1, 'appearance'>,
  prefersDark: boolean = detectSystemPrefersDark(),
): PaperThemeId {
  const appearance = settings.appearance
  if (appearance.followSystemDark === true) {
    if (prefersDark) return 'charcoal-ink'
    const preferred = appearance.preferredLightTheme
    if (preferred && (PAPER_THEME_IDS as readonly string[]).includes(preferred)) {
      return preferred
    }
    return appearance.paperTheme === 'charcoal-ink' ? 'studio-white' : appearance.paperTheme
  }
  return appearance.paperTheme
}

/** 计算写入 data-motion 的动效档位（R24 三态 + 旧 motion.mode 兼容）。 */
export function resolveMotionAttr(
  settings: Pick<SettingsV1, 'appearance' | 'motion'> & Partial<Pick<SettingsV1, 'desktop'>>,
): 'system' | 'off' | 'full' {
  if (settings.desktop?.lowLoadMode) return 'off'
  const mode = settings.appearance.motion
  if (mode === 'full') return 'full'
  if (mode === 'reduce') return 'off'
  // system（或旧设置未设置 appearance.motion）时，尊重旧 motion.mode='off'
  if (settings.motion.mode === 'off') return 'off'
  return 'system'
}

export function currentPaper(appearance: SettingsV1['appearance']) {
  const dark = detectSystemPrefersDark()
  return resolveDeskPaper(appearance, dark) ?? resolveEffectivePaperTheme({ appearance }, dark)
}

export function applySettingsToDocument(
  settings: SettingsV1,
  doc: DocumentLike | undefined = typeof document !== 'undefined' ? document : undefined,
  options?: { prefersDark?: boolean },
): void {
  if (!doc) return
  const root = doc.documentElement
  const preference = settings.appearance.language
  const locale = resolveUiLocale(preference, detectSystemLocale())
  const prefersDark = options?.prefersDark ?? detectSystemPrefersDark()
  const paperTheme = resolveEffectivePaperTheme(settings, prefersDark)
  const desk = resolveDeskPaper(settings.appearance, prefersDark)
  if (desk) root.dataset.deskPaper = desk
  else delete root.dataset.deskPaper
  const dark = getPaperTheme(paperTheme).isDark
  const dataset = {
    paper: paperTheme,
    fontSans: settings.appearance.sansFont,
    fontSerif: settings.appearance.serifFont,
    density: settings.appearance.density,
    motion: resolveMotionAttr(settings),
    locale,
  }
  for (const [name, value] of Object.entries(dataset)) {
    if (root.dataset[name] !== value) root.dataset[name] = value
  }
  if (root.classList?.toggle) root.classList.toggle('dark', dark)
  const htmlLang = htmlLangForLocale(locale)
  if (root.lang !== htmlLang) root.lang = htmlLang
  const styles = {
    '--font-scale': String(settings.appearance.fontScale),
    '--leading-body': String(settings.appearance.bodyLeading),
    '--measure-body': String(settings.appearance.measureCh) + 'ch',
    '--glass-surface': desk ? DESK_PAPERS[desk].sheet : getPaperPalette(paperTheme).sheet,
  }
  for (const [name, value] of Object.entries(styles)) {
    if (root.style.getPropertyValue?.(name) !== value) root.style.setProperty(name, value)
  }
}

export function applyPreviewAppearance(
  base: SettingsV1,
  override: Partial<SettingsV1['appearance']>,
  doc: DocumentLike | undefined = typeof document !== 'undefined' ? document : undefined,
  options?: { prefersDark?: boolean },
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
    options,
  )
}
