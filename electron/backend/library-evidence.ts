import type { CopilotCitation, CopilotTimelineEntry } from '../../src/contracts/r20'
import { findLibraryNames, withoutLibraryNames } from './library-names'
import type { LibraryHit, LibraryPage, LibrarySearchOptions } from './library-search'
import type { CitationAdder } from './library-qa-scopes'

const QUESTION_WORDS = new Set([
  'a', 'an', 'the', 'on', 'in', 'of', 'at', 'or', 'and', 'to', 'with', 'for', 'from',
  'what', 'where', 'when', 'how', 'which', 'who', 'why', 'about', 'did', 'do', 'have',
  'are', 'is', 'my', 'our', 'i', 'me', 'show', 'find', 'saved', 'notes', 'documents',
  '请', '请问', '查找', '查一下', '帮我查一下', '我的', '关于', '有关', '相关', '资料', '笔记',
  '有哪些', '的', '和', '与', '或', '有什么', '是什么', '有哪些资料', '有哪些笔记', '的资料',
])

/** Only the local, explicit personal scope uses these expansions. */
export function planLibraryEvidence(query: string, limit = 12): LibrarySearchOptions {
  const text = query.trim().slice(0, 4000)
  const names = findLibraryNames(text)
  const terms = withoutLibraryNames(text).split(/[\s,，。；;、/|()（）[\]【】"'“”‘’!?！？:：]+/)
  const tokens: string[] = []
  const seen = new Set<string>()
  for (const token of [...names, ...terms]) {
    const key = token.toLowerCase()
    if (!key || seen.has(key) || QUESTION_WORDS.has(key) || !/[\p{L}\p{N}]/u.test(key)) continue
    seen.add(key)
    tokens.push(token)
    if (tokens.length === 8) break
  }
  return { mode: 'evidence', tokens, limit }
}

function citationFor(hit: LibraryHit): Omit<CopilotCitation, 'id'> {
  const common = {
    title: hit.title,
    excerpt: hit.snippet,
    libraryKind: hit.kind,
    libraryMatches: hit.matches,
    observedAt: hit.observedAt,
    ...(hit.url ? { url: hit.url } : {}),
    ...(hit.sourceLabel ? { sourceLabel: hit.sourceLabel } : {}),
    timeBasis: 'unknown' as const,
  }
  switch (hit.kind) {
    case 'highlight':
      return { ...common, kind: 'highlight', highlightId: hit.id, title: hit.title || '划词摘录' }
    case 'local_doc':
      return {
        ...common, kind: 'local_doc', localDocId: hit.id,
        ...(hit.publishedAt ? { publishedAt: hit.publishedAt, timeBasis: 'source-published' as const } : {}),
      }
    case 'dossier':
      return { ...common, kind: 'dossier', dossierId: hit.id, sourceLabel: '选题单' }
    case 'saved':
      return { ...common, kind: 'article', sourceLabel: hit.sourceLabel || '收藏文章' }
  }
}

export function collectLibraryEvidence(
  page: LibraryPage, add: CitationAdder, timeline: CopilotTimelineEntry[], caveats: string[],
) {
  caveats.push('检索范围已锁定为「我的知识库」，只查找本机的高亮、导入文档、选题单与收藏文章。')
  for (const hit of page.hits) {
    const citation = add(citationFor(hit))
    if (!citation || !hit.observedAt || (hit.kind !== 'local_doc' && hit.kind !== 'highlight')) continue
    timeline.push({
      at: hit.observedAt,
      label: hit.kind === 'local_doc' ? '导入文档' : '划词摘录',
      detail: (hit.kind === 'highlight' ? hit.snippet : hit.title).slice(0, 90),
      citationId: citation.id,
    })
  }
}
