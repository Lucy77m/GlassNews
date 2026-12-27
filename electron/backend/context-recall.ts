import type { DatabaseSync } from 'node:sqlite'
import type {
  ContextRecallInput,
  ContextRecallItem,
  ContextRecallResult,
} from '../../src/contracts/r34'
import { extractEntityCandidates } from '../../src/core/entity-extract-pure'

type Row = Record<string, unknown>

const MAX_RECALL_ITEMS = 6
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'will', 'about', 'after', 'over',
  '最新', '消息', '报道', '发布', '公布', '回应', '表示', '今天', '今日', '目前', '已经', '进行',
  '问题', '相关', '领域', '行业', '公司', '市场', '全球', '国内', '海外', '官方', '媒体', '新闻',
  '进展', '关注', '讨论', '情况', '方面', '内容', '文章', '研究', '分析', '数据', '影响',
])

function str(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function clip(text: string, max = 160): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function normalizeUrl(raw?: string): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    parsed.hash = ''
    return parsed.toString().replace(/\/+$/, '').toLowerCase()
  } catch {
    return trimmed.toLowerCase()
  }
}

function extractRecallTerms(input: ContextRecallInput): { terms: string[]; entitySet: Set<string> } {
  const headline = str(input.headline).trim()
  const summary = str(input.summary).trim()
  const entitySet = new Set<string>()
  const ordered: string[] = []
  const seen = new Set<string>()

  const pushTerm = (raw: string, isEntity = false) => {
    const clean = raw.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (STOP_WORDS.has(key)) return
    const isAscii = /^[\x20-\x7e]+$/.test(clean)
    if (isAscii && clean.length < 3) return
    if (!isAscii && clean.length < 2) return
    if (clean.length > 28) return
    if (isEntity) entitySet.add(key)
    if (seen.has(key)) return
    seen.add(key)
    ordered.push(clean)
  }

  for (const entity of extractEntityCandidates({ headline: `${headline} ${summary}` }, 8)) {
    pushTerm(entity, true)
  }
  for (const kw of input.keywords ?? []) {
    pushTerm(kw, true)
  }

  // Supplement with ASCII domain words and 2-4 char CJK segments only if entities are sparse
  if (ordered.length < 4 && headline) {
    for (const m of headline.matchAll(/\b[A-Za-z][A-Za-z0-9.+-]{3,20}\b/g)) {
      pushTerm(m[0], false)
    }
    for (const seg of headline.split(/[^\u4e00-\u9fff]+/)) {
      if (seg.length >= 2 && seg.length <= 4) pushTerm(seg, false)
    }
  }

  return { terms: ordered.slice(0, 8), entitySet }
}

function matchTermsInText(haystack: string, terms: string[]): string[] {
  const lower = haystack.toLowerCase()
  return terms.filter((t) => lower.includes(t.toLowerCase()))
}

function recencyBonus(iso: string, nowMs: number): number {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return 0
  const days = Math.max(0, (nowMs - ms) / 86_400_000)
  if (days <= 7) return 6
  if (days <= 30) return 3
  return 1
}

function safeRows(db: DatabaseSync, sql: string, params: Array<string | number | null>): Row[] {
  try {
    return db.prepare(sql).all(...params) as Row[]
  } catch {
    return []
  }
}

export function queryContextRecall(
  db: DatabaseSync,
  input: ContextRecallInput,
  nowIso = new Date().toISOString(),
): ContextRecallResult {
  const limit = Math.max(1, Math.min(12, Math.floor(input.limit ?? MAX_RECALL_ITEMS)))
  let headline = str(input.headline).trim()
  let summary = str(input.summary).trim()
  const topicId = str(input.topicId).trim()

  if (topicId && !headline) {
    const row = safeRows(db, 'SELECT headline, neutral_summary FROM topics WHERE id = ?', [topicId])[0]
    if (row) {
      headline = str(row.headline)
      summary = summary || str(row.neutral_summary)
    }
  }

  const { terms, entitySet } = extractRecallTerms({ ...input, headline, summary })
  if (terms.length === 0) {
    return { items: [], queryTerms: [], generatedAt: nowIso }
  }

  const excludedUrl = normalizeUrl(input.articleUrl)
  const excludedLocalDocId = excludedUrl.startsWith('local-doc://')
    ? excludedUrl.slice('local-doc://'.length)
    : ''
  const nowMs = Date.parse(nowIso) || Date.now()
  const candidates: ContextRecallItem[] = []

  // 1) Highlights (excluding current articleUrl)
  const hlClauses = terms.map(
    () => "(LOWER(quote_text) LIKE ? OR LOWER(COALESCE(note, '')) LIKE ? OR LOWER(article_title) LIKE ?)",
  )
  const hlParams = terms.flatMap((t) => {
    const pat = `%${t.toLowerCase()}%`
    return [pat, pat, pat]
  })
  const hlRows = safeRows(
    db,
    `SELECT id, article_url, normalized_url, article_title, quote_text, note, source_label, category, updated_at, created_at
     FROM article_highlights
     WHERE ${hlClauses.join(' OR ')}
     ORDER BY updated_at DESC LIMIT 24`,
    hlParams,
  )
  for (const row of hlRows) {
    const url = str(row.article_url)
    const norm = normalizeUrl(str(row.normalized_url) || url)
    if (excludedUrl && (norm === excludedUrl || normalizeUrl(url) === excludedUrl)) continue
    const title = str(row.article_title) || '划词摘录'
    const quote = str(row.quote_text)
    const note = str(row.note)
    const matched = matchTermsInText(`${title} ${quote} ${note}`, terms)
    if (matched.length === 0) continue
    const entityHits = matched.filter((m) => entitySet.has(m.toLowerCase())).length
    const updatedAt = str(row.updated_at) || str(row.created_at)
    const score =
      matched.length * 10 +
      entityHits * 8 +
      (note.trim() ? 6 : 0) +
      recencyBonus(updatedAt, nowMs)
    candidates.push({
      id: `hl:${str(row.id)}`,
      kind: 'highlight',
      title,
      snippet: clip(note.trim() ? `${quote} — ${note}` : quote),
      matchedTerms: matched.slice(0, 4),
      score,
      updatedAt,
      articleUrl: url,
      highlightId: str(row.id),
      ...(str(row.source_label) ? { sourceLabel: str(row.source_label) } : {}),
      ...(str(row.category) ? { category: str(row.category) } : {}),
    })
  }

  // 2) Topic dossiers (excluding dossiers that ONLY bind the current topicId)
  const dosClauses = terms.map(
    () => "(LOWER(d.title) LIKE ? OR LOWER(COALESCE(d.angle_note, '')) LIKE ? OR LOWER(COALESCE(d.tags_json, '')) LIKE ?)",
  )
  const dosParams = terms.flatMap((t) => {
    const pat = `%${t.toLowerCase()}%`
    return [pat, pat, pat]
  })
  const dosRows = safeRows(
    db,
    `SELECT d.id, d.title, d.angle_note, d.tags_json, d.updated_at
     FROM topic_dossiers d
     WHERE ${dosClauses.join(' OR ')}
     ORDER BY d.updated_at DESC LIMIT 16`,
    dosParams,
  )
  const seenDossiers = new Set<string>()
  for (const row of dosRows) {
    const did = str(row.id)
    if (!did || seenDossiers.has(did)) continue
    const items = safeRows(
      db,
      'SELECT item_kind, entity_id, url FROM dossier_items WHERE dossier_id = ?',
      [did],
    )
    if (topicId && items.length > 0) {
      const onlySelf = items.every(
        (it) =>
          (str(it.item_kind) === 'topic' && str(it.entity_id) === topicId) ||
          (excludedUrl && normalizeUrl(str(it.url)) === excludedUrl),
      )
      if (onlySelf) continue
    }
    const title = str(row.title)
    const angle = str(row.angle_note)
    const matched = matchTermsInText(`${title} ${angle} ${str(row.tags_json)}`, terms)
    if (matched.length === 0) continue
    seenDossiers.add(did)
    const entityHits = matched.filter((m) => entitySet.has(m.toLowerCase())).length
    const updatedAt = str(row.updated_at)
    const score = matched.length * 11 + entityHits * 8 + recencyBonus(updatedAt, nowMs)
    candidates.push({
      id: `dos:${did}`,
      kind: 'dossier',
      title,
      snippet: clip(angle || title),
      matchedTerms: matched.slice(0, 4),
      score,
      updatedAt,
      dossierId: did,
    })
  }

  // 3) Local imported docs (PDF / EML / MD / HTML / TXT)
  const docClauses = terms.map(
    () => "(LOWER(title) LIKE ? OR LOWER(plain_text) LIKE ? OR LOWER(COALESCE(author, '')) LIKE ?)",
  )
  const docParams = terms.flatMap((t) => {
    const pat = `%${t.toLowerCase()}%`
    return [pat, pat, pat]
  })
  const docRows = safeRows(
    db,
    `SELECT id, doc_url, title, format, author, plain_text, updated_at
     FROM local_imported_docs
     WHERE ${docClauses.join(' OR ')}
     ORDER BY updated_at DESC LIMIT 16`,
    docParams,
  )
  for (const row of docRows) {
    const docId = str(row.id)
    if (!docId || (excludedLocalDocId && docId.toLowerCase() === excludedLocalDocId)) continue
    const title = str(row.title)
    const body = str(row.plain_text)
    const author = str(row.author)
    const matched = matchTermsInText(`${title} ${author} ${body.slice(0, 4000)}`, terms)
    if (matched.length === 0) continue
    const entityHits = matched.filter((m) => entitySet.has(m.toLowerCase())).length
    const updatedAt = str(row.updated_at)
    const score = matched.length * 10 + entityHits * 8 + recencyBonus(updatedAt, nowMs)
    candidates.push({
      id: `doc:${docId}`,
      kind: 'local_doc',
      title,
      snippet: clip(body),
      matchedTerms: matched.slice(0, 4),
      score,
      updatedAt,
      localDocId: docId,
      articleUrl: `local-doc://${docId}`,
      sourceLabel: str(row.format).toUpperCase(),
    })
  }

  candidates.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
  const deduped: ContextRecallItem[] = []
  const seenKeys = new Set<string>()
  for (const item of candidates) {
    if (seenKeys.has(item.id)) continue
    seenKeys.add(item.id)
    deduped.push(item)
    if (deduped.length >= limit) break
  }

  return {
    items: deduped,
    queryTerms: terms,
    generatedAt: nowIso,
  }
}
