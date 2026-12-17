import type { ArticleBlock } from '@/contracts/backend'
import type { FrontPageEntry } from '@/contracts/front-page'
import type { DailyBriefing } from '@/contracts/r8'
import { getBroadsheetAudio, segmentsFromArticleBlocks, type BroadsheetAudioSegment } from './broadsheet-audio'

export function startArticleListening(
  title: string,
  blocks: ArticleBlock[] | undefined | null,
  options: { startIndex?: number } = {},
): boolean {
  const segments = segmentsFromArticleBlocks(blocks ?? [], 'article')
  if (segments.length === 0) return false
  getBroadsheetAudio().playQueue(title || 'article', segments, options.startIndex ?? 0)
  return true
}

export function buildFrontPageAudioSegments(entries: FrontPageEntry[]): BroadsheetAudioSegment[] {
  const segments: BroadsheetAudioSegment[] = []
  entries.forEach((entry, index) => {
    let text = entry.headline.trim()
    if (!text) return
    if (entry.difference) {
      const before = entry.difference.before?.value ?? ''
      const after = entry.difference.after?.value ?? ''
      if (before || after) text = `${text}. ${before} -> ${after}`
    }
    segments.push({ id: `front-page-${index}`, text })
  })
  return segments
}

export function startFrontPageListening(entries: FrontPageEntry[], title = 'front page'): boolean {
  const segments = buildFrontPageAudioSegments(entries)
  if (segments.length === 0) return false
  getBroadsheetAudio().playQueue(title, segments, 0)
  return true
}

export function buildBriefingAudioSegments(briefing: DailyBriefing): BroadsheetAudioSegment[] {
  const segments: BroadsheetAudioSegment[] = []
  if (briefing.leadSummary?.trim()) {
    segments.push({ id: 'briefing-lead', text: briefing.leadSummary.trim() })
  }
  if (briefing.aiPolishedLead?.trim()) {
    segments.push({ id: 'briefing-ai-lead', text: briefing.aiPolishedLead.trim() })
  }
  briefing.topTopics.forEach((topic, index) => {
    const text = `${topic.headline}${topic.sourceLabels?.length ? ` (${topic.sourceLabels.slice(0, 2).join(', ')})` : ''}`
    segments.push({ id: `briefing-topic-${index}`, text, ...(topic.leadUrl ? { href: topic.leadUrl } : {}) })
  })
  briefing.watchedUpdates.forEach((item, index) => {
    if (item.changeSummary?.trim()) segments.push({ id: `briefing-watch-${index}`, text: `${item.headline}: ${item.changeSummary}` })
  })
  briefing.keywordHits.forEach((item, index) => {
    if (item.title?.trim()) segments.push({ id: `briefing-keyword-${index}`, text: item.title, href: item.url })
  })
  return segments
}

export function startBriefingListening(briefing: DailyBriefing, title = 'briefing'): boolean {
  const segments = buildBriefingAudioSegments(briefing)
  if (segments.length === 0) return false
  getBroadsheetAudio().playQueue(title, segments, 0)
  return true
}
