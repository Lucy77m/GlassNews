import {
  buildSpotlightSpans,
  collectSpotlightKeywords,
  normalizeSpotlightKeywords,
  SPOTLIGHT_MAX_PER_TEXT,
  SPOTLIGHT_MIN_KEYWORD_LENGTH,
  type PersonalTrackKeywordSource,
  type SpotlightSpan,
} from '../lib/spotlight-match'

export {
  buildSpotlightSpans,
  collectSpotlightKeywords,
  normalizeSpotlightKeywords,
  SPOTLIGHT_MAX_PER_TEXT,
  SPOTLIGHT_MIN_KEYWORD_LENGTH,
  type PersonalTrackKeywordSource,
  type SpotlightSpan,
}

export interface SpotlightTextSegment {
  text: string
  highlighted: boolean
}

/** 规范化屏蔽词列表：去空白、去重（大小写不敏感）、上限 200 条。 */
export function normalizeBlocklistKeywords(raw: readonly string[] | undefined | null): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const clean = entry.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 200) break
  }
  return out
}

/** 判断文本是否命中屏蔽词（ASCII 忽略大小写，CJK 精确子串匹配）。 */
export function matchesKeywordBlocklist(
  text: string,
  blocklist: readonly string[] | undefined | null,
): boolean {
  if (!text) return false
  const terms = normalizeBlocklistKeywords(blocklist)
  if (terms.length === 0) return false
  const lower = text.toLowerCase()
  for (const term of terms) {
    if (lower.includes(term.toLowerCase())) return true
  }
  return false
}

/** 使用屏蔽词过滤条目列表（纯函数）。 */
export function filterByKeywordBlocklist<T>(
  items: readonly T[],
  blocklist: readonly string[] | undefined | null,
  extractText: (item: T) => string,
): T[] {
  const terms = normalizeBlocklistKeywords(blocklist)
  if (terms.length === 0) return [...items]
  const loweredTerms = terms.map((t) => t.toLowerCase())
  return items.filter((item) => {
    const haystack = extractText(item).toLowerCase()
    if (!haystack) return true
    for (const term of loweredTerms) {
      if (haystack.includes(term)) return false
    }
    return true
  })
}

/**
 * 将纯文本按 Spotlight 关心词拆分为安全渲染片段（零 dangerouslySetInnerHTML，供 React 文本节点使用）。
 */
export function splitTextForSpotlight(
  text: string,
  keywords: readonly string[] | undefined | null,
): SpotlightTextSegment[] {
  if (!text) return []
  const spans = buildSpotlightSpans(text, keywords)
  if (spans.length === 0) return [{ text, highlighted: false }]
  const segments: SpotlightTextSegment[] = []
  let cursor = 0
  for (const span of spans) {
    if (span.start > cursor) {
      segments.push({ text: text.slice(cursor, span.start), highlighted: false })
    }
    segments.push({ text: text.slice(span.start, span.end), highlighted: true })
    cursor = span.end
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false })
  }
  return segments
}
