import type { DatabaseSync } from 'node:sqlite'
import type {
  ContextRecallInput,
  ContextRecallItem,
  ContextRecallResult,
} from '../../src/contracts/r34'
import { extractLiteralHeadlineEntities } from '../../src/core/entity-extract-pure'
import { findLibraryNames } from './library-names'
import {
  searchLibrary, searchLibraryInSlices,
  type LibraryHit, type LibraryPage, type LibrarySearchOptions,
} from './library-search'

const MAX_RECALL_ITEMS = 6
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'will', 'about', 'after', 'over',
  '最新', '消息', '报道', '发布', '公布', '回应', '表示', '今天', '今日', '目前', '已经', '进行',
  '问题', '相关', '领域', '行业', '公司', '市场', '全球', '国内', '海外', '官方', '媒体', '新闻',
  '进展', '关注', '讨论', '情况', '方面', '内容', '文章', '研究', '分析', '数据', '影响',
])

function recallTerms(headline: string, summary: string, keywords: string[]) {
  const terms: string[] = []
  const seen = new Set<string>()
  const add = (raw: string) => {
    const term = raw.trim()
    const key = term.toLowerCase()
    if (term.length < (/^[\x20-\x7e]+$/.test(term) ? 3 : 2) || term.length > 60) return
    if (terms.length === 8 || STOP_WORDS.has(key) || seen.has(key)) return
    if ([...seen].some((other) => other.includes(key))) return
    seen.add(key)
    terms.push(term)
  }
  // Keep the spelling the reader saw. Clustering can canonicalize one brand
  // into a related company, which would give a false reason for recall.
  keywords.forEach(add)
  for (const text of [headline, summary]) {
    if (!text) continue
    findLibraryNames(text).forEach(add)
    for (const term of extractLiteralHeadlineEntities(text)) {
      const offset = text.toLowerCase().indexOf(term.toLowerCase())
      if (offset >= 0) add(text.slice(offset, offset + term.length))
    }
  }

  if (!terms.length && headline) {
    for (const match of headline.matchAll(/\b[A-Za-z][A-Za-z0-9.+-]{3,20}\b/g)) add(match[0])
    for (const segment of headline.split(/[^\u4e00-\u9fff]+/)) if (segment.length <= 4) add(segment)
  }
  return terms
}

function planRecall(db: DatabaseSync, input: ContextRecallInput): LibrarySearchOptions {
  const topicId = input.topicId?.trim()
  const topic = topicId && !input.headline?.trim()
    ? db.prepare('SELECT headline, neutral_summary FROM topics WHERE id = ?').get(topicId)
    : undefined
  const headline = input.headline?.trim() || String(topic?.headline ?? '')
  const summary = input.summary?.trim() || String(topic?.neutral_summary ?? '')
  return {
    mode: 'recall',
    tokens: recallTerms(headline, summary, input.keywords ?? []),
    excludeUrl: input.articleUrl,
    excludeTopicId: topicId,
    limit: Math.max(1, Math.min(12, Math.floor(input.limit ?? MAX_RECALL_ITEMS))),
  }
}

function toRecallItem(hit: LibraryHit): ContextRecallItem[] {
  if (hit.kind === 'saved') return []
  const { kind, id, title, snippet, updatedAt, score, matches } = hit
  const target = kind === 'local_doc' ? { id: `doc:${id}`, localDocId: id }
    : kind === 'highlight' ? { id: `hl:${id}`, highlightId: id, category: hit.category }
    : { id: `dos:${id}`, dossierId: id }
  return [{
    ...target, kind, title, snippet, updatedAt, score,
    matchedTerms: matches.slice(0, 4).map((match) => match.query),
    libraryMatches: matches,
    ...(hit.url ? { articleUrl: hit.url } : {}),
    ...(hit.sourceLabel ? { sourceLabel: hit.sourceLabel } : {}),
  }]
}

function recallResult(page: LibraryPage, queryTerms: string[], generatedAt: string): ContextRecallResult {
  return { items: page.hits.flatMap(toRecallItem), queryTerms, generatedAt }
}

export function queryContextRecall(db: DatabaseSync, input: ContextRecallInput, nowIso = new Date().toISOString()) {
  const plan = planRecall(db, input)
  return recallResult(searchLibrary(db, plan), plan.tokens, nowIso)
}

export async function queryContextRecallInSlices(
  db: DatabaseSync,
  input: ContextRecallInput,
  cancelled: () => boolean,
  nowIso = new Date().toISOString(),
) {
  const plan = planRecall(db, input)
  const page = await searchLibraryInSlices(db, plan, cancelled)
  return recallResult(page, plan.tokens, nowIso)
}
