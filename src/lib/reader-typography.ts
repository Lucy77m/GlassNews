import type { ReaderFontFamily, ReaderMeasure } from '@/contracts/r23'

export const READER_FONT_FAMILIES: readonly ReaderFontFamily[] = ['serif', 'sans', 'mono']
export const READER_MEASURES: readonly ReaderMeasure[] = ['narrow', 'standard', 'wide']

export const READER_MEASURE_CSS: Record<ReaderMeasure, string> = {
  narrow: '58ch',
  standard: '66ch',
  wide: '78ch',
}

const FONT_OVERRIDES: Record<ReaderFontFamily, string | null> = {
  serif: null,
  sans: 'var(--font-sans)',
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Noto Sans Mono CJK SC', monospace",
}

export function normalizeReaderFontFamily(raw: unknown): ReaderFontFamily {
  return raw === 'sans' || raw === 'mono' ? raw : 'serif'
}

export function normalizeReaderMeasure(raw: unknown): ReaderMeasure {
  return raw === 'narrow' || raw === 'wide' ? raw : 'standard'
}

export interface ReaderTypography {
  fontFamily: ReaderFontFamily
  measure: ReaderMeasure
  style: Record<string, string>
}

/** 字体风格（衬线 / 无衬线 / 等宽）与栏宽三档（窄 / 标准 / 宽）热切样式映射。 */
export function resolveReaderTypography(settings?: {
  reading?: { readerFontFamily?: unknown; readerMeasure?: unknown }
}): ReaderTypography {
  const fontFamily = normalizeReaderFontFamily(settings?.reading?.readerFontFamily)
  const measure = normalizeReaderMeasure(settings?.reading?.readerMeasure)
  const style: Record<string, string> = {
    '--measure-body': READER_MEASURE_CSS[measure],
  }
  const override = FONT_OVERRIDES[fontFamily]
  if (override) {
    style['--font-editorial'] = override
    style['--font-display'] = override
  }
  return { fontFamily, measure, style }
}
