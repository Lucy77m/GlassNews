import type { SearchDocKind } from '@/contracts/r8'
import type { CommandItem, ResultSection } from './palette-types'

export const hitSection: Record<SearchDocKind, ResultSection> = {
  topic: 'news', rumor: 'news', source: 'articles', article: 'articles', comment: 'articles',
  saved: 'notes', highlight: 'notes', local_doc: 'notes', reading_history: 'notes', github: 'github',
  debate: 'other', dossier: 'other', weekly_review: 'other', directory: 'other',
}

const order = ['news', 'articles', 'notes', 'github', 'other', 'search', 'views', 'themes', 'actions'] as const

/** The visual groups are the single source of both option indices and Enter targets. */
export function paletteSections(items: CommandItem[]) {
  let index = 0
  return order.flatMap(groupId => {
    const entries = items.filter(item => (item.section ?? (item.group === 'topics' ? 'news' : item.group)) === groupId)
      .map(item => ({ item, index: index++ }))
    return entries.length ? [{ groupId, entries }] : []
  })
}

/** Title pieces with their place in the title; every other piece is a match. */
export function markedTitleParts(title: string, query: string) {
  let at = 0
  return titleParts(title, query).map((text, i) => {
    const part = { at, text, hit: i % 2 === 1 }
    at += text.length
    return part
  })
}

export function titleParts(title: string, query: string) {
  const words = query.trim().split(/\s+/).filter(w => w && !w.startsWith('-') && !w.includes(':'))
    .sort((a, b) => b.length - a.length).slice(0, 24)
  if (!words.length) return [title]
  const escaped = words.map(w => w.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'))
  return title.split(new RegExp('(' + escaped.join('|') + ')', 'iu'))
}
