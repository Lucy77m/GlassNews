import type { PaperThemeId } from '../styles/palette'
import type { DesktopSettingsV1 } from './schema'

export const DESK_PAPER_FALLBACK = {
  'amethyst-dusk': 'studio-white',
  'peach-teal': 'newsprint-burgundy',
  'navy-ivory': 'ivory-carbon',
  'fuji-dawn': 'studio-white',
  'aubergine-butter': 'charcoal-ink',
} as const satisfies Record<string, PaperThemeId>
export type DeskPaperId = keyof typeof DESK_PAPER_FALLBACK
export type PaperChoice = PaperThemeId | DeskPaperId
type Appearance = DesktopSettingsV1['appearance']

export function isDeskPaper(value: unknown): value is DeskPaperId {
  return typeof value === 'string' && Object.hasOwn(DESK_PAPER_FALLBACK, value)
}

// Also used before settings migration, while Electron is creating the window.
export function resolveDeskPaper(a: Record<string, unknown>, prefersDark: boolean): DeskPaperId | undefined {
  const auto = a.followSystemDark === true
  const id = auto ? (prefersDark ? a.deskNightPaper : a.deskLightPaper) : a.deskPaper
  const fallback = auto ? (prefersDark ? 'charcoal-ink' : a.preferredLightTheme) : a.paperTheme
  if (auto && !prefersDark && fallback === 'charcoal-ink') return
  return isDeskPaper(id) && DESK_PAPER_FALLBACK[id] === fallback ? id : undefined
}

export function choosePaper(a: Appearance, id: PaperChoice, followSystemDark = false) {
  const deskPaper = isDeskPaper(id) ? id : undefined
  const paperTheme = isDeskPaper(id) ? DESK_PAPER_FALLBACK[id] : id
  const night = paperTheme === 'charcoal-ink'
  return {
    paperTheme, deskPaper, followSystemDark,
    preferredLightTheme: night ? a.preferredLightTheme ?? 'studio-white' : paperTheme,
    deskLightPaper: night ? a.deskLightPaper : deskPaper,
    deskNightPaper: night ? deskPaper : a.deskNightPaper,
  } satisfies Partial<Appearance>
}
