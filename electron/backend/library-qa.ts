import type { DatabaseSync } from 'node:sqlite'
import type {
  CopilotCitation,
  CopilotScopeKind,
  CopilotTimelineEntry,
  LibraryQaResult,
} from '../../src/contracts/r20'
import type { CoverageLensResult } from '../../src/contracts/r20'
import { r36 as libraryMessages } from '../../src/i18n/locales/zh-CN/r36'
import { computeCoverageLens } from '../../src/lib/coverage-lens'
import { collectLibraryEvidence, planLibraryEvidence } from './library-evidence'
import { searchLibrary, type LibraryPage } from './library-search'
import { collectDossierScopeCitations, collectProviderLibraryCitations } from './library-qa-scopes'

export interface LibraryQaInput {
  query: string
  scopeKind?: CopilotScopeKind
  scopeEntityId?: string
  scopeUrl?: string
  selectionText?: string
}

type Row = Record<string, unknown>

const MAX_CITATIONS = 12
const MAX_EVIDENCE_EXCERPT = 240

function safeRows(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row[] {
  try {
    return db.prepare(sql).all(...params) as Row[]
  } catch {
    return []
  }
}

function safeRow(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row | undefined {
  try {
    return db.prepare(sql).get(...params) as Row | undefined
  } catch {
    return undefined
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function clip(text: string, max = MAX_EVIDENCE_EXCERPT): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function tokenize(query: string): string[] {
  return Array.from(
    new Set(
      String(query ?? '')
        .toLowerCase()
        .split(/[\s,，。；;、/|()（）[\]【】"'“”‘’!?！？:：]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  ).slice(0, 8)
}

function escapeFtsPhrase(token: string): string {
  return `"${token.replace(/"/g, '""')}"`
}

function isTrustedTimeBasis(basis: string): boolean {
  return basis === 'source-published' || basis === 'source-updated'
}

function normalizeUrlKey(raw: string): string {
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

interface CitationCollector {
  citations: CopilotCitation[]
  seen: Set<string>
}

function addCitation(
  collector: CitationCollector,
  base: Omit<CopilotCitation, 'id'>,
): CopilotCitation | null {
  if (collector.citations.length >= MAX_CITATIONS) return null
  const dedupeKey = base.libraryKind
    ? [base.libraryKind, base.highlightId ?? base.dossierId ?? base.localDocId ?? base.url].join('|')
    : `${base.kind}|${normalizeUrlKey(base.url ?? '')}|${base.title.toLowerCase()}|${base.excerpt.slice(0, 48)}`
  if (collector.seen.has(dedupeKey)) return null
  collector.seen.add(dedupeKey)
  const citation: CopilotCitation = { id: `S${collector.citations.length + 1}`, ...base }
  collector.citations.push(citation)
  return citation
}

function sourceFromRow(row: Row, kind: CopilotCitation['kind'] = 'source'): Omit<CopilotCitation, 'id'> {
  const basis = str(row.time_basis) || 'unknown'
  const published = str(row.published_at)
  const observed = str(row.captured_at) || str(row.observed_at)
  const citation: Omit<CopilotCitation, 'id'> = {
    kind,
    title: str(row.title) || str(row.headline) || '未命名来源',
    excerpt: clip(str(row.excerpt) || str(row.body) || str(row.neutral_summary)),
    ...(str(row.url) ? { url: str(row.url) } : {}),
    ...(str(row.source_label) ? { sourceLabel: str(row.source_label) } : {}),
    ...(str(row.topic_id) ? { topicId: str(row.topic_id) } : {}),
    ...(observed ? { observedAt: observed } : {}),
    timeBasis: basis === 'source-published' || basis === 'source-updated' || basis === 'unknown' ? (basis as CopilotCitation['timeBasis']) : 'unknown',
  }
  if (isTrustedTimeBasis(basis) && published) citation.publishedAt = published
  const rumorState = str(row.rumor_signal)
  if (rumorState && rumorState !== 'none') citation.rumorState = rumorState
  else {
    const effective = str(row.effective_state)
    if (effective && effective !== 'none') citation.rumorState = effective
  }
  return citation
}

function timeLabel(citation: CopilotCitation): string {
  if (citation.publishedAt && isTrustedTimeBasis(str(citation.timeBasis))) {
    return `来源时间 ${citation.publishedAt.slice(0, 16).replace('T', ' ')}`
  }
  if (citation.observedAt) {
    return `来源未提供可核验发布时间（本机观测 ${citation.observedAt.slice(0, 16).replace('T', ' ')}）`
  }
  return '来源未提供可核验发布时间'
}

/**
 * Zero-AI 本地证据合成引擎：零 Key、零网络、零生成式模型。
 * 聚合本地 FTS5 搜索索引、报道版本、溯源/传闻状态与划词高亮，
 * 输出带 [S1]..[Sn] 可回溯引用的结构化证据包与时间线摘要。
 */
export function askLocalLibrary(
  db: DatabaseSync, input: LibraryQaInput, nowIso = new Date().toISOString(),
  evidence?: LibraryPage | 'provider',
): LibraryQaResult {
  const privateLocal = input.scopeKind === 'library' && evidence !== 'provider'
  const query = String(input.query ?? '').trim() || (privateLocal ? String(input.selectionText ?? '').trim() : '')
  const tokens = tokenize(query)
  const collector: CitationCollector = { citations: [], seen: new Set() }
  const timeline: CopilotTimelineEntry[] = []
  const caveats: string[] = ['本回答由本地规则确定性合成，不调用任何生成式模型。']
  let hasUnverified = false
  let hasDebunked = false
  let unknownTimeCount = 0

  const recordRumorState = (state: string | undefined) => {
    if (!state) return
    if (state === 'unverified' || state === 'rumor') hasUnverified = true
    if (state === 'debunked') hasDebunked = true
  }

  // 1) 当前选中文本：作为最高优先级的现场证据
  const selection = String(input.selectionText ?? '').trim()
  if (selection && !privateLocal) {
    addCitation(collector, {
      kind: 'article',
      title: '当前选中文本',
      excerpt: clip(selection, 400),
      ...(input.scopeUrl ? { url: input.scopeUrl } : {}),
      timeBasis: 'unknown',
    })
    caveats.push('已参考当前选中文本作为问答上下文。')
  }

  const add = (base: Omit<CopilotCitation, 'id'>) => addCitation(collector, base)
  const isIsolatedScope = input.scopeKind === 'library' || input.scopeKind === 'dossier'

  // 2a) R34 专一范围：我的知识库（library）或指定选题单（dossier）
  if (input.scopeKind === 'library') {
    if (evidence === 'provider') {
      collectProviderLibraryCitations(db, tokens, add, timeline, caveats)
    } else {
      const page = evidence ?? searchLibrary(db, planLibraryEvidence(query, MAX_CITATIONS))
      collectLibraryEvidence(page, add, timeline, caveats)
    }
  } else if (input.scopeKind === 'dossier' && input.scopeEntityId) {
    collectDossierScopeCitations(db, input.scopeEntityId, add, timeline, caveats)
  }

  // 2) 议题 / 文章范围证据
  if (input.scopeKind === 'topic' && input.scopeEntityId) {
    const topic = safeRow(db, 'SELECT * FROM topics WHERE id = ?', [input.scopeEntityId])
    if (topic) {
      const rumor = safeRow(
        db,
        'SELECT auto_state, user_override_state, rumor_domain FROM topic_rumor_state WHERE topic_id = ?',
        [input.scopeEntityId],
      )
      const effectiveRumor = str(rumor?.user_override_state) || str(rumor?.auto_state)
      recordRumorState(effectiveRumor)
      const rows = safeRows(
        db,
        `SELECT s.id, s.title, s.excerpt, s.url, s.platform, s.region, s.source_label, s.published_at,
                s.captured_at, COALESCE(s.time_basis, 'unknown') AS time_basis,
                COALESCE(sp.provenance_kind, 'unknown') AS provenance_kind,
                COALESCE(sp.is_reprint, 0) AS is_reprint,
                COALESCE(sp.rumor_signal, 'none') AS rumor_signal
         FROM sources s
         JOIN topic_sources ts ON ts.source_id = s.id
         LEFT JOIN source_provenance sp ON sp.source_id = s.id
         WHERE ts.topic_id = ?
         ORDER BY CASE WHEN COALESCE(sp.is_reprint, 0) = 1 THEN 1 ELSE 0 END ASC, s.captured_at DESC
         LIMIT 16`,
        [input.scopeEntityId],
      )
      let reprintCount = 0
      for (const row of rows) {
        if (Number(row.is_reprint ?? 0) === 1) {
          reprintCount += 1
          continue
        }
        recordRumorState(str(row.rumor_signal))
        const fake = {
          ...row,
          title: row.title,
          topic_id: input.scopeEntityId,
          effective_state: effectiveRumor,
        }
        const added = addCitation(collector, sourceFromRow(fake, 'source'))
        if (added) timeline.push({
          at: str(row.published_at) && isTrustedTimeBasis(str(row.time_basis)) ? str(row.published_at) : str(row.captured_at),
          label: str(row.source_label) || str(row.platform) || '来源',
          detail: clip(str(row.title), 100),
          citationId: added.id,
        })
      }
      if (reprintCount > 0) {
        caveats.push(`已折叠 ${reprintCount} 条相似转载，不重复计入证据。`)
      }

      // 报道版本变更
      const revisions = safeRows(
        db,
        `SELECT r.source_id, r.title, r.excerpt, r.url, r.observed_at, r.published_at, r.time_basis,
                s.source_label
         FROM report_revisions r
         LEFT JOIN sources s ON s.id = r.source_id
         WHERE r.topic_id = ?
         ORDER BY r.source_id ASC, r.observed_seq ASC, r.id ASC
         LIMIT 40`,
        [input.scopeEntityId],
      )
      const lastBySource = new Map<string, Row>()
      let revisionCited = 0
      for (const rev of revisions) {
        const sid = str(rev.source_id)
        const prev = lastBySource.get(sid)
        lastBySource.set(sid, rev)
        if (!prev) continue
        const changedTitle = str(prev.title) !== str(rev.title)
        const changedExcerpt = str(prev.excerpt) !== str(rev.excerpt)
        if (!changedTitle && !changedExcerpt) continue
        if (revisionCited < 4) {
          const added = addCitation(collector, {
            kind: 'revision',
            title: `报道版本变化 · ${str(rev.source_label) || '来源'}`,
            excerpt: clip(
              `${changedTitle ? `标题：${str(prev.title)} → ${str(rev.title)}。` : ''}${changedExcerpt ? `导语：${str(prev.excerpt)} → ${str(rev.excerpt)}` : ''}`,
            ),
            ...(str(rev.url) ? { url: str(rev.url) } : {}),
            ...(str(rev.source_label) ? { sourceLabel: str(rev.source_label) } : {}),
            topicId: input.scopeEntityId,
            observedAt: str(rev.observed_at),
            timeBasis: (isTrustedTimeBasis(str(rev.time_basis)) ? str(rev.time_basis) : 'unknown') as CopilotCitation['timeBasis'],
            ...(isTrustedTimeBasis(str(rev.time_basis)) && str(rev.published_at) ? { publishedAt: str(rev.published_at) } : {}),
          })
          revisionCited += 1
          if (added) timeline.push({
            at: str(rev.observed_at),
            label: '报道版本更新',
            detail: clip(changedTitle ? `${str(prev.title)} → ${str(rev.title)}` : str(rev.excerpt), 100),
            citationId: added.id,
          })
        }
      }
    }
  }

  if (input.scopeKind === 'article' && input.scopeUrl) {
    const urlKey = normalizeUrlKey(input.scopeUrl)
    const articleDocs = safeRows(
      db,
      `SELECT * FROM search_index_docs
       WHERE kind = 'article' AND (LOWER(COALESCE(url, '')) = ? OR LOWER(COALESCE(url, '')) = ?)
       LIMIT 2`,
      [String(input.scopeUrl).trim().toLowerCase(), urlKey],
    )
    for (const doc of articleDocs) {
      addCitation(collector, {
        kind: 'article',
        title: str(doc.title) || '当前文章',
        excerpt: clip(str(doc.body), 320),
        ...(str(doc.url) ? { url: str(doc.url) } : {}),
        ...(str(doc.source_label) ? { sourceLabel: str(doc.source_label) } : {}),
        observedAt: str(doc.updated_at),
        ...(str(doc.published_at) ? { publishedAt: str(doc.published_at), timeBasis: 'source-published' as const } : { timeBasis: 'unknown' as const }),
      })
    }
    const highlights = safeRows(
      db,
      `SELECT id, article_url, article_title, quote_text, note, source_label, created_at
       FROM article_highlights
       WHERE LOWER(normalized_url) = ? OR LOWER(article_url) = ?
       ORDER BY created_at DESC LIMIT 8`,
      [urlKey, String(input.scopeUrl).trim().toLowerCase()],
    )
    for (const hl of highlights) {
      addCitation(collector, {
        kind: 'highlight',
        title: str(hl.article_title) || '文章摘录',
        excerpt: clip(`${str(hl.quote_text)}${str(hl.note) ? `（笔记：${str(hl.note)}）` : ''}`),
        ...(str(hl.article_url) ? { url: str(hl.article_url) } : {}),
        ...(str(hl.source_label) ? { sourceLabel: str(hl.source_label) } : {}),
        highlightId: str(hl.id),
        observedAt: str(hl.created_at),
        timeBasis: 'unknown',
      })
    }
  }

  // 3) 关键词全库检索：FTS5 优先，短词回退 LIKE（library / dossier 专一范围不混入全库热榜噪声）
  if (!isIsolatedScope && tokens.length > 0) {
    const canUseFts = tokens.every((tok) => tok.length >= 3)
    let searchRows: Row[] = []
    if (canUseFts) {
      try {
        searchRows = db
          .prepare(
            `SELECT d.* FROM search_index_fts f
             JOIN search_index_docs d ON d.doc_id = f.doc_id
             WHERE search_index_fts MATCH ?
             ORDER BY COALESCE(d.published_at, d.updated_at) DESC LIMIT 24`,
          )
          .all(tokens.map(escapeFtsPhrase).join(' AND ')) as Row[]
      } catch {
        searchRows = []
      }
    }
    if (searchRows.length === 0) {
      const clauses: string[] = []
      const params: string[] = []
      for (const tok of tokens) {
        const pattern = `%${tok}%`
        clauses.push(
          "(LOWER(COALESCE(title, '')) LIKE ? OR LOWER(COALESCE(body, '')) LIKE ? OR LOWER(COALESCE(tags, '')) LIKE ? OR LOWER(COALESCE(translation_text, '')) LIKE ?)",
        )
        params.push(pattern, pattern, pattern, pattern)
      }
      searchRows = safeRows(
        db,
        `SELECT * FROM search_index_docs WHERE ${clauses.join(' AND ')} ORDER BY COALESCE(published_at, updated_at) DESC LIMIT 14`,
        params,
      )
    }
    for (const doc of searchRows) {
      const kind = str(doc.kind)
      const isLocalDoc = kind === 'local_doc' || str(doc.url).startsWith('local-doc://')
      const mapped: CopilotCitation['kind'] =
        isLocalDoc
          ? 'local_doc'
          : kind === 'topic'
            ? 'topic'
            : kind === 'highlight'
              ? 'highlight'
              : kind === 'article'
                ? 'article'
                : 'source'
      // 检索索引用导入时间给无日期的本地文档排序；引用只认文档自身的日期，不能把导入时间说成发布时间。
      const publishedAt = mapped === 'local_doc'
        ? str(safeRow(db, "SELECT published_at FROM local_imported_docs WHERE id = ? AND format <> 'pdf'", [str(doc.entity_id)])?.published_at)
        : str(doc.published_at)
      const basis = (mapped === 'source' || mapped === 'article' || mapped === 'local_doc') && publishedAt
        ? 'source-published'
        : 'unknown'
      addCitation(collector, {
        kind: mapped,
        title: str(doc.title) || '本地记录',
        excerpt: clip(str(doc.body) || str(doc.title)),
        ...(str(doc.url) ? { url: str(doc.url) } : {}),
        ...(str(doc.source_label) ? { sourceLabel: str(doc.source_label) } : {}),
        ...(mapped === 'topic' ? { topicId: str(doc.entity_id) } : {}),
        ...(mapped === 'highlight' ? { highlightId: str(doc.entity_id) } : {}),
        ...(mapped === 'local_doc' ? { localDocId: str(doc.entity_id) } : {}),
        observedAt: str(doc.updated_at),
        timeBasis: basis as CopilotCitation['timeBasis'],
        ...(basis === 'source-published' ? { publishedAt } : {}),
      })
      if (collector.citations.length >= MAX_CITATIONS) break
    }
  }

  // 4) 本地主题 + 划词摘录补充
  if (!isIsolatedScope && tokens.length > 0 && collector.citations.length < MAX_CITATIONS) {
    const topicRows = safeRows(
      db,
      `SELECT t.id, t.headline, t.neutral_summary, t.updated_at, trs.user_override_state, trs.auto_state
       FROM topics t LEFT JOIN topic_rumor_state trs ON trs.topic_id = t.id
       WHERE ${tokens.map(() => "(LOWER(t.headline) LIKE ? OR LOWER(t.neutral_summary) LIKE ?)").join(' OR ')}
       ORDER BY t.heat_index DESC LIMIT 4`,
      tokens.flatMap((tok) => [`%${tok}%`, `%${tok}%`]),
    )
    for (const topic of topicRows) {
      recordRumorState(str(topic.user_override_state) || str(topic.auto_state))
      addCitation(collector, {
        kind: 'topic',
        title: str(topic.headline) || '本地议题',
        excerpt: clip(str(topic.neutral_summary)),
        topicId: str(topic.id),
        observedAt: str(topic.updated_at),
        timeBasis: 'unknown',
      })
    }
  }

  if (!isIsolatedScope && tokens.length > 0 && collector.citations.length < MAX_CITATIONS) {
    const highlightRows = safeRows(
      db,
      `SELECT id, article_url, article_title, quote_text, note, source_label, created_at
       FROM article_highlights
       WHERE ${tokens.map(() => "(LOWER(quote_text) LIKE ? OR LOWER(COALESCE(note, '')) LIKE ? OR LOWER(article_title) LIKE ?)").join(' OR ')}
       ORDER BY created_at DESC LIMIT 4`,
      tokens.flatMap((tok) => [`%${tok}%`, `%${tok}%`, `%${tok}%`]),
    )
    for (const hl of highlightRows) {
      addCitation(collector, {
        kind: 'highlight',
        title: str(hl.article_title) || '划词摘录',
        excerpt: clip(`${str(hl.quote_text)}${str(hl.note) ? `（笔记：${str(hl.note)}）` : ''}`),
        ...(str(hl.article_url) ? { url: str(hl.article_url) } : {}),
        ...(str(hl.source_label) ? { sourceLabel: str(hl.source_label) } : {}),
        highlightId: str(hl.id),
        observedAt: str(hl.created_at),
        timeBasis: 'unknown',
      })
    }
  }

  // 统计未知时间来源与传闻风险
  for (const citation of collector.citations) {
    recordRumorState(citation.rumorState)
    if (!citation.publishedAt) unknownTimeCount += 1
  }

  // 去重并按时间升序生成时间线（仅保留有可读时间的条目）
  timeline.sort((a, b) => (a.at || '').localeCompare(b.at || ''))
  const dedupedTimeline: CopilotTimelineEntry[] = []
  const timelineSeen = new Set<string>()
  for (const entry of timeline) {
    if (!entry.at) continue
    const key = `${entry.at}|${entry.detail}`
    if (timelineSeen.has(key)) continue
    timelineSeen.add(key)
    dedupedTimeline.push(entry)
    if (dedupedTimeline.length >= 12) break
  }

  if (hasUnverified) caveats.push('证据中包含待证传闻（unverified），请以官方或当事方后续公开信息为准，切勿直接当作既定事实。')
  if (hasDebunked) caveats.push('证据中包含已辟谣内容（debunked），请勿引用为事实。')
  if (unknownTimeCount > 0) caveats.push('部分来源未提供可核验发布时间，仅列示本机观测时间，不代表来源发布时间。')
  if (collector.citations.length === 0) {
    caveats.push(privateLocal ? '当前知识库没有匹配项。' : '本地资料库暂无与该问题直接匹配的证据，可先在桌面端同步更多来源或打开相关文章。')
  }

  const answer = privateLocal && !collector.citations.length
    ? libraryMessages['r36.evidence.none']
    : buildDeterministicAnswer(query, collector.citations, dedupedTimeline)

  return {
    query,
    answer,
    citations: collector.citations,
    timeline: dedupedTimeline,
    caveats,
    hasRumorRisk: hasUnverified || hasDebunked,
    hasUnknownTime: unknownTimeCount > 0,
    generatedAt: nowIso,
  }
}

function buildDeterministicAnswer(query: string, citations: CopilotCitation[], timeline: CopilotTimelineEntry[]): string {
  const headline = query ? `关于「${query}」` : '基于当前范围'
  if (citations.length === 0) {
    return `${headline}，本地资料库暂未找到可回溯证据。可以尝试更换关键词、扩大时间范围，或在桌面端先同步相关来源与打开文章正文。`
  }
  const lines: string[] = []
  lines.push(`${headline}，本地资料库汇总到 ${citations.length} 条可回溯证据（零 AI 确定性合成）：`)
  for (const citation of citations.slice(0, 6)) {
    const source = citation.sourceLabel ? `${citation.sourceLabel} · ` : ''
    const excerpt = citation.excerpt ? `：${citation.excerpt}` : ''
    lines.push(`[${citation.id}] ${citation.title}（${source}${timeLabel(citation)}）${excerpt}`)
  }
  if (timeline.length > 0) {
    lines.push(`时间线要点：${timeline.slice(0, 4).map((t) => `${t.at.slice(0, 16).replace('T', ' ')} ${t.label}`).join('；')}`)
  }
  return lines.join('\n')
}

/** R20：确定性五维信源覆盖与盲点（基于去重转载后的独立来源）。 */
export function getTopicCoverage(db: DatabaseSync, topicId: string): CoverageLensResult | null {
  const topic = safeRow(db, 'SELECT id, headline, updated_at FROM topics WHERE id = ?', [topicId])
  if (!topic) return null
  const rows = safeRows(
    db,
    `SELECT s.id, s.platform, s.url, s.region, s.title, s.source_label,
            COALESCE(s.time_basis, 'unknown') AS time_basis, s.published_at, s.captured_at,
            COALESCE(sp.provenance_kind, 'unknown') AS provenance_kind,
            COALESCE(sp.is_reprint, 0) AS is_reprint,
            COALESCE(sp.rumor_signal, 'none') AS rumor_signal
     FROM sources s
     JOIN topic_sources ts ON ts.source_id = s.id
     LEFT JOIN source_provenance sp ON sp.source_id = s.id
     WHERE ts.topic_id = ?`,
    [topicId],
  )
  const collapsedReprintCount = 0
  const sources = rows.map((row) => {
    const isReprint = Number(row.is_reprint ?? 0) === 1
    // computeCoverageLens 会自动把 isReprint=true 的来源计入 collapsedReprintCount
    return {
      id: str(row.id),
      platform: str(row.platform),
      sourceLabel: str(row.source_label),
      url: str(row.url),
      region: str(row.region),
      title: str(row.title),
      provenanceKind: str(row.provenance_kind),
      isReprint,
      rumorSignal: str(row.rumor_signal),
    }
  })
  return computeCoverageLens({ topicId, sources, collapsedReprintCount })
}
