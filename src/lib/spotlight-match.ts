export interface SpotlightSpan {
  start: number
  end: number
}

export const SPOTLIGHT_MIN_KEYWORD_LENGTH = 2
export const SPOTLIGHT_MAX_PER_TEXT = 16

export function normalizeSpotlightKeywords(raw: readonly string[] | undefined | null): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const clean = entry.trim()
    if (clean.length < SPOTLIGHT_MIN_KEYWORD_LENGTH) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 100) break
  }
  return out
}

export interface PersonalTrackKeywordSource {
  keywords?: readonly string[]
  name?: string
}

/** 合并关心词与个人主线关键词，去噪并保持确定性顺序。 */
export function collectSpotlightKeywords(
  boostKeywords: readonly string[] | undefined,
  personalTracks: readonly PersonalTrackKeywordSource[] | undefined,
  extra: readonly string[] = [],
): string[] {
  const merged: string[] = []
  if (Array.isArray(boostKeywords)) merged.push(...boostKeywords)
  if (Array.isArray(personalTracks)) {
    for (const track of personalTracks) {
      if (track && Array.isArray(track.keywords)) merged.push(...track.keywords)
    }
  }
  merged.push(...extra)
  return normalizeSpotlightKeywords(merged)
}

/**
 * 在纯文本上定位 Spotlight 关心词区间（不区分 ASCII 大小写，CJK 精确匹配）。
 * 单段最多 SPOTLIGHT_MAX_PER_TEXT 处，区间不重叠，结果按 start 升序。
 */
export function buildSpotlightSpans(text: string, keywords: readonly string[] | undefined | null): SpotlightSpan[] {
  if (!text) return []
  const cleanKeywords = normalizeSpotlightKeywords(keywords)
  if (cleanKeywords.length === 0) return []

  const lowerText = text.toLowerCase()
  const matches: SpotlightSpan[] = []

  for (const keyword of cleanKeywords) {
    const needle = keyword.toLowerCase()
    const needleLen = needle.length
    if (needleLen < SPOTLIGHT_MIN_KEYWORD_LENGTH) continue
    let cursor = 0
    while (cursor <= lowerText.length - needleLen) {
      const idx = lowerText.indexOf(needle, cursor)
      if (idx < 0) break
      matches.push({ start: idx, end: idx + needleLen })
      cursor = idx + needleLen
      if (matches.length >= SPOTLIGHT_MAX_PER_TEXT * 4) break
    }
    if (matches.length >= SPOTLIGHT_MAX_PER_TEXT * 4) break
  }

  if (matches.length === 0) return []
  matches.sort((a, b) => a.start - b.start || b.end - a.end)

  const result: SpotlightSpan[] = []
  let lastEnd = -1
  for (const span of matches) {
    if (span.start < lastEnd) continue
    result.push(span)
    lastEnd = span.end
    if (result.length >= SPOTLIGHT_MAX_PER_TEXT) break
  }
  return result
}
