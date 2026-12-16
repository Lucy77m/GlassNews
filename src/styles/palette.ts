
import { tr } from '@/i18n/runtime'

export const PAPER_THEME_IDS = [
  'studio-white',
  'ivory-carbon',
  'newsprint-burgundy',
  'stone-pine',
  'charcoal-ink',
] as const

export type PaperThemeId = (typeof PAPER_THEME_IDS)[number]

export const LEGACY_PAPER_THEME_MAP: Record<string, PaperThemeId> = {
  'warm-porcelain': 'studio-white',
  'smoky-quartz': 'newsprint-burgundy',
  moonstone: 'ivory-carbon',
  tourmaline: 'stone-pine',
}

export function resolvePaperThemeId(raw: unknown): PaperThemeId {
  if (typeof raw !== 'string') return 'studio-white'
  if ((PAPER_THEME_IDS as readonly string[]).includes(raw)) {
    return raw as PaperThemeId
  }
  return LEGACY_PAPER_THEME_MAP[raw] ?? 'studio-white'
}

export type PaperPalette = {
  canvas: string
  paper: string
  sheet: string
  sidebar: string
  surface: string
  surfaceTint: string
  surfaceSubtle: string
  surfaceElevated: string
  surfaceGlassPill: string
  surfaceGlassPillHover: string
  ink: string
  inkMuted: string
  inkSubtle: string
  accent: string
  accentHover: string
  accentSoft: string
  accentSoftHover: string
  accentTint: string
  accentBorder: string
  accentSelection: string
  accentGlow: string
  accentFocusRing: string
  focusRing: string
  vermilion: string
  vermilionHover: string
  vermilionSoft: string
  vermilionBorder: string
  pine: string
  pineSoft: string
  pineBorder: string
  amber: string
  amberSoft: string
  amberBorder: string
  ruleStrong: string
  rule: string
  ruleSubtle: string
  ruleDivider: string
  inputBorder: string
  trackWell: string
  segmentTrack: string
  accentFadeFill: string
}

export type PaperThemeSpec = {
  id: PaperThemeId
  label: string
  inkLabel: string
  description: string
  /** 是否为出版级夜间纸面（仅 charcoal-ink 为 true，默认仍为亮色纸面）。 */
  isDark: boolean
  palette: PaperPalette
}

export const PAPER_THEMES: readonly PaperThemeSpec[] = [
  {
    id: 'studio-white',
    get label() { return tr('common.sobaiGallery') },
    get inkLabel() { return tr('common.swissBlue') },
    get description() { return tr('common.pureWhiteGalleryPaperSwiss') },
    isDark: false,
    palette: {
      canvas: '#F3F4F6',
      paper: '#FAFAFB',
      sheet: '#FFFFFF',
      sidebar: '#F3F4F6',
      surface: '#FFFFFF',
      surfaceTint: '#F7F8FA',
      surfaceSubtle: '#EEF0F3',
      surfaceElevated: 'rgba(255, 255, 255, 0.92)',
      surfaceGlassPill: 'rgba(255, 255, 255, 0.88)',
      surfaceGlassPillHover: 'rgba(255, 255, 255, 0.98)',
      ink: '#111214',
      inkMuted: '#4B4F58',
      inkSubtle: '#616671',
      accent: '#1B54C6',
      accentHover: '#1544A3',
      accentSoft: '#EDF3FE',
      accentSoftHover: '#DFEAFC',
      accentTint: 'rgba(27, 84, 198, 0.08)',
      accentBorder: 'rgba(27, 84, 198, 0.32)',
      accentSelection: 'rgba(27, 84, 198, 0.14)',
      accentGlow: 'rgba(27, 84, 198, 0.22)',
      accentFocusRing: 'rgba(27, 84, 198, 0.18)',
      focusRing: '#1B54C6',
      vermilion: '#B8382B',
      vermilionHover: '#962B20',
      vermilionSoft: '#FDF0EE',
      vermilionBorder: 'rgba(184, 56, 43, 0.28)',
      pine: '#1E6B47',
      pineSoft: '#ECF6F0',
      pineBorder: 'rgba(30, 107, 71, 0.26)',
      amber: '#8A530B',
      amberSoft: '#FCF4E6',
      amberBorder: 'rgba(138, 83, 11, 0.28)',
      ruleStrong: 'rgba(17, 18, 20, 0.16)',
      rule: 'rgba(17, 18, 20, 0.095)',
      ruleSubtle: 'rgba(17, 18, 20, 0.06)',
      ruleDivider: 'rgba(17, 18, 20, 0.12)',
      inputBorder: 'rgba(17, 18, 20, 0.24)',
      trackWell: 'rgba(17, 18, 20, 0.07)',
      segmentTrack: 'rgba(17, 18, 20, 0.055)',
      accentFadeFill: 'rgba(27, 84, 198, 0.12)',
    },
  },
  {
    id: 'ivory-carbon',
    get label() { return tr('common.hardcoverPages') },
    get inkLabel() { return tr('common.pureCarbonInk') },
    get description() { return tr('common.slightlyWarmHardcoverPagesPure') },
    isDark: false,
    palette: {
      canvas: '#F2EFE9',
      paper: '#F8F6F0',
      sheet: '#FCFBF7',
      sidebar: '#F2EFE9',
      surface: '#FFFFFF',
      surfaceTint: '#F6F3EC',
      surfaceSubtle: '#ECE8DF',
      surfaceElevated: 'rgba(255, 255, 255, 0.90)',
      surfaceGlassPill: 'rgba(255, 255, 255, 0.86)',
      surfaceGlassPillHover: 'rgba(255, 255, 255, 0.98)',
      ink: '#161513',
      inkMuted: '#4E4A44',
      inkSubtle: '#615C54',
      accent: '#1C1B19',
      accentHover: '#32302C',
      accentSoft: '#EAE6DD',
      accentSoftHover: '#DFDAD0',
      accentTint: 'rgba(28, 27, 25, 0.07)',
      accentBorder: 'rgba(28, 27, 25, 0.28)',
      accentSelection: 'rgba(28, 27, 25, 0.12)',
      accentGlow: 'rgba(28, 27, 25, 0.18)',
      accentFocusRing: 'rgba(28, 27, 25, 0.16)',
      focusRing: '#1C1B19',
      vermilion: '#AD3A29',
      vermilionHover: '#8C2C1E',
      vermilionSoft: '#F9EDE8',
      vermilionBorder: 'rgba(173, 58, 41, 0.28)',
      pine: '#236443',
      pineSoft: '#EAF2EC',
      pineBorder: 'rgba(35, 100, 67, 0.26)',
      amber: '#85510E',
      amberSoft: '#F8EFE0',
      amberBorder: 'rgba(133, 81, 14, 0.28)',
      ruleStrong: 'rgba(22, 21, 19, 0.17)',
      rule: 'rgba(22, 21, 19, 0.10)',
      ruleSubtle: 'rgba(22, 21, 19, 0.065)',
      ruleDivider: 'rgba(22, 21, 19, 0.13)',
      inputBorder: 'rgba(22, 21, 19, 0.26)',
      trackWell: 'rgba(22, 21, 19, 0.075)',
      segmentTrack: 'rgba(22, 21, 19, 0.055)',
      accentFadeFill: 'rgba(28, 27, 25, 0.10)',
    },
  },
  {
    id: 'newsprint-burgundy',
    get label() { return tr('common.financialNewsprint') },
    get inkLabel() { return tr('common.burgundy') },
    get description() { return tr('common.lightAndWarmNewsprintBurgundy') },
    isDark: false,
    palette: {
      canvas: '#F3EAE1',
      paper: '#F9F2EA',
      sheet: '#FDF9F4',
      sidebar: '#F3EAE1',
      surface: '#FFFDFB',
      surfaceTint: '#F6EDE4',
      surfaceSubtle: '#EEE3D8',
      surfaceElevated: 'rgba(255, 253, 251, 0.90)',
      surfaceGlassPill: 'rgba(255, 253, 251, 0.86)',
      surfaceGlassPillHover: 'rgba(255, 253, 251, 0.98)',
      ink: '#1A1514',
      inkMuted: '#524642',
      inkSubtle: '#62544E',
      accent: '#981B38',
      accentHover: '#7B142C',
      accentSoft: '#F7E8EB',
      accentSoftHover: '#F0D9DE',
      accentTint: 'rgba(152, 27, 56, 0.08)',
      accentBorder: 'rgba(152, 27, 56, 0.30)',
      accentSelection: 'rgba(152, 27, 56, 0.14)',
      accentGlow: 'rgba(152, 27, 56, 0.22)',
      accentFocusRing: 'rgba(152, 27, 56, 0.16)',
      focusRing: '#981B38',
      vermilion: '#B03528',
      vermilionHover: '#8F281E',
      vermilionSoft: '#FBECE8',
      vermilionBorder: 'rgba(176, 53, 40, 0.28)',
      pine: '#1E6647',
      pineSoft: '#EBF4EE',
      pineBorder: 'rgba(30, 102, 71, 0.26)',
      amber: '#8A500B',
      amberSoft: '#FAF0DE',
      amberBorder: 'rgba(138, 80, 11, 0.28)',
      ruleStrong: 'rgba(26, 21, 20, 0.18)',
      rule: 'rgba(26, 21, 20, 0.105)',
      ruleSubtle: 'rgba(26, 21, 20, 0.065)',
      ruleDivider: 'rgba(26, 21, 20, 0.135)',
      inputBorder: 'rgba(26, 21, 20, 0.26)',
      trackWell: 'rgba(26, 21, 20, 0.075)',
      segmentTrack: 'rgba(26, 21, 20, 0.055)',
      accentFadeFill: 'rgba(152, 27, 56, 0.12)',
    },
  },
  {
    id: 'stone-pine',
    get label() { return tr('common.constructionStonePaper') },
    get inkLabel() { return tr('common.deepPineInk') },
    get description() { return tr('common.neutralLightLimePaperDeep') },
    isDark: false,
    palette: {
      canvas: '#EDEFEC',
      paper: '#F5F7F5',
      sheet: '#FBFCFB',
      sidebar: '#EDEFEC',
      surface: '#FFFFFF',
      surfaceTint: '#F2F4F1',
      surfaceSubtle: '#E7EAE6',
      surfaceElevated: 'rgba(255, 255, 255, 0.90)',
      surfaceGlassPill: 'rgba(255, 255, 255, 0.86)',
      surfaceGlassPillHover: 'rgba(255, 255, 255, 0.98)',
      ink: '#141916',
      inkMuted: '#49524C',
      inkSubtle: '#5A645D',
      accent: '#1B5C41',
      accentHover: '#144832',
      accentSoft: '#E8F3ED',
      accentSoftHover: '#D8EADF',
      accentTint: 'rgba(27, 92, 65, 0.08)',
      accentBorder: 'rgba(27, 92, 65, 0.30)',
      accentSelection: 'rgba(27, 92, 65, 0.14)',
      accentGlow: 'rgba(27, 92, 65, 0.20)',
      accentFocusRing: 'rgba(27, 92, 65, 0.16)',
      focusRing: '#1B5C41',
      vermilion: '#B23B2B',
      vermilionHover: '#902E21',
      vermilionSoft: '#F9ECE9',
      vermilionBorder: 'rgba(178, 59, 43, 0.28)',
      pine: '#1B5C41',
      pineSoft: '#E8F3ED',
      pineBorder: 'rgba(27, 92, 65, 0.26)',
      amber: '#85520D',
      amberSoft: '#F8F0E1',
      amberBorder: 'rgba(133, 82, 13, 0.28)',
      ruleStrong: 'rgba(20, 25, 22, 0.17)',
      rule: 'rgba(20, 25, 22, 0.10)',
      ruleSubtle: 'rgba(20, 25, 22, 0.065)',
      ruleDivider: 'rgba(20, 25, 22, 0.13)',
      inputBorder: 'rgba(20, 25, 22, 0.26)',
      trackWell: 'rgba(20, 25, 22, 0.075)',
      segmentTrack: 'rgba(20, 25, 22, 0.055)',
      accentFadeFill: 'rgba(27, 92, 65, 0.12)',
    },
  },
  {
    id: 'charcoal-ink',
    get label() { return tr('common.warmCharcoalBlackInk') },
    get inkLabel() { return tr('common.ivoryInkBronzeGold') },
    get description() { return tr('common.publicationGradeWarmCharcoalNight') },
    isDark: true,
    palette: {
      canvas: '#131312',
      paper: '#171614',
      sheet: '#1E1D1A',
      sidebar: '#131312',
      surface: '#242320',
      surfaceTint: '#1B1A18',
      surfaceSubtle: '#2C2A26',
      surfaceElevated: 'rgba(36, 35, 32, 0.92)',
      surfaceGlassPill: 'rgba(38, 37, 34, 0.86)',
      surfaceGlassPillHover: 'rgba(48, 46, 42, 0.96)',
      ink: '#ECE8E0',
      inkMuted: '#B8B2A7',
      inkSubtle: '#918B80',
      accent: '#C99E61',
      accentHover: '#D8B074',
      accentSoft: '#2E281F',
      accentSoftHover: '#393124',
      accentTint: 'rgba(201, 158, 97, 0.12)',
      accentBorder: 'rgba(201, 158, 97, 0.36)',
      accentSelection: 'rgba(201, 158, 97, 0.22)',
      accentGlow: 'rgba(201, 158, 97, 0.16)',
      accentFocusRing: 'rgba(201, 158, 97, 0.24)',
      focusRing: '#C99E61',
      vermilion: '#E06D5E',
      vermilionHover: '#EF8374',
      vermilionSoft: '#3A211D',
      vermilionBorder: 'rgba(224, 109, 94, 0.34)',
      pine: '#5EB085',
      pineSoft: '#1B2C24',
      pineBorder: 'rgba(94, 176, 133, 0.32)',
      amber: '#DFA84E',
      amberSoft: '#33281A',
      amberBorder: 'rgba(223, 168, 78, 0.32)',
      ruleStrong: 'rgba(236, 232, 224, 0.18)',
      rule: 'rgba(236, 232, 224, 0.11)',
      ruleSubtle: 'rgba(236, 232, 224, 0.07)',
      ruleDivider: 'rgba(236, 232, 224, 0.13)',
      inputBorder: 'rgba(236, 232, 224, 0.24)',
      trackWell: 'rgba(236, 232, 224, 0.08)',
      segmentTrack: 'rgba(236, 232, 224, 0.06)',
      accentFadeFill: 'rgba(201, 158, 97, 0.14)',
    },
  },
] as const

export const PAPER_THEME_MAP: Record<PaperThemeId, PaperThemeSpec> = {
  'studio-white': PAPER_THEMES[0],
  'ivory-carbon': PAPER_THEMES[1],
  'newsprint-burgundy': PAPER_THEMES[2],
  'stone-pine': PAPER_THEMES[3],
  'charcoal-ink': PAPER_THEMES[4],
}

export function getPaperTheme(id?: PaperThemeId | string): PaperThemeSpec {
  return PAPER_THEME_MAP[resolvePaperThemeId(id)]
}

export function getPaperPalette(id?: PaperThemeId | string): PaperPalette {
  return getPaperTheme(id).palette
}

export const PALETTE = PAPER_THEME_MAP['studio-white'].palette

export function getLightGlassCardOptics(paperTheme?: PaperThemeId) {
  const spec = getPaperTheme(paperTheme)
  const palette = spec.palette
  if (spec.isDark) {
    return {
      tintColor: palette.surface,
      borderColor: palette.ink,
      borderAlpha: 0.13,
      borderWidth: 1,
      outlineColor: palette.ink,
      outlineAlpha: 0.05,
      dark: {
        tintColor: palette.surface,
        tint: 0.86,
        borderColor: palette.ink,
        borderAlpha: 0.13,
        outlineColor: palette.ink,
        outlineAlpha: 0.05,
      },
    }
  }
  return {
    tintColor: palette.surface,
    borderColor: palette.ink,
    borderAlpha: 0.1,
    borderWidth: 1,
    outlineColor: palette.ink,
    outlineAlpha: 0.035,
    dark: {
      tintColor: palette.surface,
      tint: 0.78,
      borderColor: palette.ink,
      borderAlpha: 0.1,
      outlineColor: palette.ink,
      outlineAlpha: 0.035,
    },
  }
}

export function getExportLightOptics(paperTheme?: PaperThemeId) {
  const spec = getPaperTheme(paperTheme)
  const palette = spec.palette
  if (spec.isDark) {
    return {
      tintColor: palette.surface,
      borderColor: palette.ink,
      borderAlpha: 0.13,
      borderWidth: 1,
      outlineColor: palette.ink,
      outlineAlpha: 0.05,
      dark: {
        tintColor: palette.surface,
        tint: 0.9,
        borderColor: palette.ink,
        borderAlpha: 0.13,
        outlineColor: palette.ink,
        outlineAlpha: 0.05,
      },
    }
  }
  return {
    tintColor: palette.surface,
    borderColor: palette.ink,
    borderAlpha: 0.1,
    borderWidth: 1,
    outlineColor: palette.ink,
    outlineAlpha: 0.035,
    dark: {
      tintColor: palette.surface,
      tint: 0.82,
      borderColor: palette.ink,
      borderAlpha: 0.1,
      outlineColor: palette.ink,
      outlineAlpha: 0.035,
    },
  }
}

export const LIGHT_GLASS_CARD_OPTICS = getLightGlassCardOptics('studio-white')

export const EXPORT_LIGHT_OPTICS = getExportLightOptics('studio-white')

export const COHORT_PALETTE = [
  '#3B5B8A',
  '#3D6E5C',
  '#6B6E75',
  '#9A6B3A',
  '#9E4B44',
] as const
