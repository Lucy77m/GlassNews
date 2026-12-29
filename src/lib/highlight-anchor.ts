import type { ArticleBlock } from '@/contracts/backend'
import { libraryLiteralPattern } from '@/contracts/library-match'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { decodeDisplayEntities } from './editorial-display'
import { tr } from '@/i18n/runtime'

export interface TextRange {
  start: number
  end: number
}

export interface FindMatchSpan {
  start: number
  end: number
  active: boolean
  matchIndex: number
}

export interface AnnotatedSegment {
  text: string
  start: number
  end: number
  highlight?: ArticleHighlight
  findMatch?: boolean
  findActive?: boolean
  findMatchIndex?: number
  /** R20：纯视觉 Spotlight 关心词轻标层，不改变划词高亮偏移。 */
  spotlight?: boolean
}

export interface ArticleFindMatch {
  matchIndex: number
  blockIndex: number
  listItemIndex?: number
  start: number
  end: number
}

/**
 * Resolves a stored highlight's character range within a decoded block's text.
 * Fallback order: exact offset match -> exact quote scored by prefix/suffix/distance -> case-insensitive quote.
 */
export function resolveHighlightRangeInText(
  text: string,
  hl: Pick<ArticleHighlight, 'startOffset' | 'endOffset' | 'quoteText' | 'prefixText' | 'suffixText'>,
): TextRange | null {
  const quote = hl.quoteText
  if (!text || !quote) return null

  if (
    hl.startOffset >= 0 &&
    hl.endOffset > hl.startOffset &&
    hl.endOffset <= text.length &&
    text.slice(hl.startOffset, hl.endOffset) === quote
  ) {
    return { start: hl.startOffset, end: hl.endOffset }
  }

  const occurrences: number[] = []
  let cursor = 0
  while (cursor <= text.length - quote.length) {
    const idx = text.indexOf(quote, cursor)
    if (idx < 0) break
    occurrences.push(idx)
    cursor = idx + 1
  }

  if (occurrences.length > 0) {
    if (occurrences.length === 1) {
      return { start: occurrences[0], end: occurrences[0] + quote.length }
    }
    const prefix = hl.prefixText ?? ''
    const suffix = hl.suffixText ?? ''
    let bestIdx = occurrences[0]
    let bestScore = -1
    let bestDistance = Number.POSITIVE_INFINITY

    for (const idx of occurrences) {
      let score = 0
      if (prefix) {
        const before = text.slice(Math.max(0, idx - prefix.length), idx)
        if (before === prefix) score += 4
        else if (before.endsWith(prefix.slice(-Math.min(12, prefix.length)))) score += 2
      }
      if (suffix) {
        const after = text.slice(idx + quote.length, idx + quote.length + suffix.length)
        if (after === suffix) score += 4
        else if (after.startsWith(suffix.slice(0, Math.min(12, suffix.length)))) score += 2
      }
      const distance = Math.abs(idx - hl.startOffset)
      if (score > bestScore || (score === bestScore && distance < bestDistance)) {
        bestScore = score
        bestDistance = distance
        bestIdx = idx
      }
    }
    return { start: bestIdx, end: bestIdx + quote.length }
  }

  const lowerText = text.toLowerCase()
  const lowerQuote = quote.toLowerCase()
  const ciIdx = lowerText.indexOf(lowerQuote)
  if (ciIdx >= 0) {
    return { start: ciIdx, end: ciIdx + quote.length }
  }

  return null
}

/**
 * Splits plain text into non-overlapping React-safe segments carrying both user highlights and Ctrl+F matches.
 * Never produces HTML strings.
 */
export function buildAnnotatedSegments(
  text: string,
  highlights: ArticleHighlight[],
  findSpans: FindMatchSpan[] = [],
  spotlightSpans: Array<{ start: number; end: number }> = [],
): AnnotatedSegment[] {
  if (!text) return []

  const resolvedHighlights: Array<{ range: TextRange; highlight: ArticleHighlight }> = []
  for (const hl of highlights) {
    const range = resolveHighlightRangeInText(text, hl)
    if (range) resolvedHighlights.push({ range, highlight: hl })
  }

  const validFindSpans = findSpans.filter(
    (span) => span.start >= 0 && span.end > span.start && span.end <= text.length,
  )
  const validSpotlightSpans = Array.isArray(spotlightSpans)
    ? spotlightSpans.filter((span) => span.start >= 0 && span.end > span.start && span.end <= text.length)
    : []

  if (resolvedHighlights.length === 0 && validFindSpans.length === 0 && validSpotlightSpans.length === 0) {
    return [{ text, start: 0, end: text.length }]
  }

  const points = new Set<number>([0, text.length])
  for (const item of resolvedHighlights) {
    points.add(item.range.start)
    points.add(item.range.end)
  }
  for (const span of validFindSpans) {
    points.add(span.start)
    points.add(span.end)
  }
  for (const span of validSpotlightSpans) {
    points.add(span.start)
    points.add(span.end)
  }

  const sortedPoints = Array.from(points).sort((a, b) => a - b)
  const segments: AnnotatedSegment[] = []

  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const start = sortedPoints[i]
    const end = sortedPoints[i + 1]
    if (end <= start) continue

    // Most recent highlight wins on overlap
    let matchedHighlight: ArticleHighlight | undefined
    for (const item of resolvedHighlights) {
      if (item.range.start <= start && item.range.end >= end) {
        matchedHighlight = item.highlight
        break
      }
    }

    let matchedFind: FindMatchSpan | undefined
    for (const span of validFindSpans) {
      if (span.start <= start && span.end >= end) {
        matchedFind = span
        if (span.active) break
      }
    }

    const matchedSpotlight = validSpotlightSpans.some((span) => span.start <= start && span.end >= end)

    segments.push({
      text: text.slice(start, end),
      start,
      end,
      highlight: matchedHighlight,
      findMatch: Boolean(matchedFind),
      findActive: Boolean(matchedFind?.active),
      findMatchIndex: matchedFind?.matchIndex,
      ...(matchedSpotlight ? { spotlight: true } : {}),
    })
  }

  return segments
}

export interface FindMatchesOptions {
  matchBoundary?: boolean
}

export function findMatchesInBlocks(
  blocks: ArticleBlock[],
  rawQuery: string,
  options?: FindMatchesOptions,
): ArticleFindMatch[] {
  const trimmed = rawQuery.trim()
  const needle = trimmed.toLowerCase()
  if (!needle) return []

  const results: ArticleFindMatch[] = []
  let matchIndex = 0
  const boundaryRe = options?.matchBoundary
    ? new RegExp(libraryLiteralPattern(trimmed), 'gi')
    : null

  const scanText = (rawText: string, blockIndex: number, listItemIndex?: number) => {
    const decoded = decodeDisplayEntities(rawText)
    if (boundaryRe) {
      boundaryRe.lastIndex = 0
      let found: RegExpExecArray | null
      while ((found = boundaryRe.exec(decoded)) !== null) {
        if (!found[0]) break
        results.push({
          matchIndex,
          blockIndex,
          listItemIndex,
          start: found.index,
          end: found.index + found[0].length,
        })
        matchIndex += 1
      }
      return
    }
    const lower = decoded.toLowerCase()
    let cursor = 0
    while (cursor <= lower.length - needle.length) {
      const idx = lower.indexOf(needle, cursor)
      if (idx < 0) break
      results.push({
        matchIndex,
        blockIndex,
        listItemIndex,
        start: idx,
        end: idx + needle.length,
      })
      matchIndex += 1
      cursor = idx + Math.max(1, needle.length)
    }
  }

  blocks.forEach((block, blockIndex) => {
    if (block.type === 'image') return
    if (block.type === 'list') {
      block.items.forEach((item, listItemIndex) => scanText(item, blockIndex, listItemIndex))
      return
    }
    scanText(block.text, blockIndex)
  })

  return results
}

export const HIGHLIGHT_COLOR_LABELS: Record<HighlightColor, string> = {
  get amber() { return tr('common.amber') },
  get pine() { return tr('common.pineGreen') },
  get vermilion() { return tr('common.cinnabar') },
}

export function formatCitationQuote(
  quoteText: string,
  articleTitle: string,
  sourceLabel: string | undefined,
  articleUrl: string,
): string {
  const cleanQuote = quoteText.trim().replace(/\r?\n/g, '\n> ')
  const cleanTitle = articleTitle.trim()
  const sourcePart = sourceLabel?.trim() ? `（${sourceLabel.trim()}）` : ''
  const urlPart = articleUrl.trim() ? `\n${articleUrl.trim()}` : ''
  return `> ${cleanQuote}\n— 《${cleanTitle}》${sourcePart}${urlPart}`
}
