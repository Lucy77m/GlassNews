import { DESK_PAPER_FALLBACK, isDeskPaper, type DeskPaperId, type PaperChoice } from '@/settings/desk-paper'
import { tr } from '@/i18n/runtime'
import { getLightGlassCardOptics, getExportLightOptics, getPaperTheme, PAPER_THEMES, type PaperThemeId } from './palette'

export const DESK_PAPERS = {
  'amethyst-dusk': {
    canvas: ['#EFE7FA', '#F4E8F0', '#FAEBDF'], sidebar: ['#2E1856', '#403D6E', '#64457F'],
    lead: ['#F1E9FB', '#F7E6EE', '#FBE9DA'], decoration: ['#9A6FD6', '#DBA29E', '#F4C99E'],
    sheet: '#FEFCFF', ink: '#22163A', inkMuted: '#4C3F63', inkSubtle: '#62547A', accent: '#6A3FAE', secondary: '#A2453A',
  },
  'peach-teal': {
    canvas: ['#FBE3D3', '#FBEADD', '#F3EFE6'], sidebar: ['#0A3C48', '#0F4C59', '#1A6470'],
    lead: ['#FDE8DA', '#FBEFE4', '#E4F1EF'], decoration: ['#0F5A68', '#4FC3C9', '#FFBE98'],
    sheet: '#FFFDFA', ink: '#10272D', inkMuted: '#3B5056', inkSubtle: '#4E6167', accent: '#0F5A68', secondary: '#A5452A',
  },
  'navy-ivory': {
    canvas: ['#F6EFDD', '#F8F2E4', '#F3EEE6'], sidebar: ['#131436', '#1B2350', '#26376A'],
    lead: ['#FAF1DA', '#F8F2E6', '#E9ECF6'], decoration: ['#1F2F78', '#7C9FC4', '#D9A02B'],
    sheet: '#FFFDF8', ink: '#15172F', inkMuted: '#444860', inkSubtle: '#575B72', accent: '#1F2F78', secondary: '#85570A',
  },
  'fuji-dawn': {
    canvas: ['#F6E3DA', '#EDE0E2', '#DCE3EF'], sidebar: ['#F4DACD', '#E5D7DD', '#D2DAEA'],
    lead: ['#F9E7DD', '#F1E6E8', '#E4EAF5'], decoration: ['#3E5079', '#C0B7BE', '#ECC8B8'],
    sheet: '#FFFDFC', ink: '#1C2338', inkMuted: '#414A63', inkSubtle: '#4F5871', accent: '#3E5079', secondary: '#9C432B',
  },
  'aubergine-butter': {
    canvas: ['#1D0F1A', '#21121F', '#2A1826'], sidebar: ['#170B14', '#1D0F1A', '#2B1725'],
    lead: ['#3B2033', '#402638', '#4A3134'], decoration: ['#906E84', '#E9A9BE', '#FFEDAB'],
    sheet: '#2C1826', ink: '#F7EFE4', inkMuted: '#D3C2C9', inkSubtle: '#B7A3AD', accent: '#FFEDAB', secondary: '#E9A9BE',
  },
} as const

export function paperSpec(id: PaperChoice) {
  if (!isDeskPaper(id)) return getPaperTheme(id)
  const base = getPaperTheme(DESK_PAPER_FALLBACK[id])
  const { canvas, sidebar, lead, decoration, ...colors } = DESK_PAPERS[id]
  const label = tr(`r40.${id}`)
  const inkLabel = tr(`r40.${id}.ink`)
  const gradient = (deg: number, stops: readonly string[]) =>
    'linear-gradient(' + deg + 'deg, ' + stops[0] + ', ' + stops[1] + ' 52%, ' + stops[2] + ')'
  return {
    ...base, id, label, inkLabel, description: label + ' · ' + inkLabel,
    canvasPaint: gradient(120, canvas), sidebarPaint: gradient(175, sidebar),
    palette: { ...base.palette, ...colors, canvas: canvas[1], sidebar: sidebar[1], surface: colors.sheet },
  }
}

export function paperChoices() {
  return [...PAPER_THEMES, ...(Object.keys(DESK_PAPERS) as DeskPaperId[]).map(paperSpec)]
}

export function deskOptics(fallback?: PaperThemeId, exporting = false) {
  const optics = exporting ? getExportLightOptics(fallback) : getLightGlassCardOptics(fallback)
  const id = typeof document !== 'undefined' && document.documentElement.dataset.deskPaper
  if (!isDeskPaper(id)) return optics
  const { sheet, ink } = DESK_PAPERS[id]
  const colors = { tintColor: sheet, borderColor: ink, outlineColor: ink }
  return { ...optics, ...colors, dark: { ...optics.dark, ...colors } }
}
