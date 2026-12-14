import type { ArticleBlock } from '@/contracts/backend'
import { decodeDisplayEntities } from './editorial-display'

export interface ArticleTocItem {
  id: string
  blockIndex: number
  level: 2 | 3
  text: string
}

export function extractArticleToc(blocks: ArticleBlock[]): ArticleTocItem[] {
  const items: ArticleTocItem[] = []
  blocks.forEach((block, blockIndex) => {
    if (block.type !== 'heading') return
    const text = decodeDisplayEntities(block.text).trim()
    if (!text) return
    items.push({
      id: `gn-heading-${blockIndex}`,
      blockIndex,
      level: block.level === 2 ? 2 : 3,
      text,
    })
  })
  return items
}

export function estimateReadingMinutes(
  blocks: ArticleBlock[],
  fallbackText?: string,
): { minutes: number; charCount: number } {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'image') continue
    if (block.type === 'list') {
      parts.push(...block.items)
    } else {
      parts.push(block.text)
    }
  }
  const combined = parts.length > 0 ? parts.join(' ') : (fallbackText ?? '')
  const cjkMatches = combined.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g)
  const cjkCount = cjkMatches ? cjkMatches.length : 0
  const latinWords = combined
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length

  const charCount = cjkCount + latinWords
  if (charCount === 0) return { minutes: 1, charCount: 0 }
  const rawMinutes = cjkCount / 380 + latinWords / 220
  return {
    minutes: Math.max(1, Math.round(rawMinutes)),
    charCount,
  }
}
