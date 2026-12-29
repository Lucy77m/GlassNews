import type { DatabaseSync } from 'node:sqlite'
import type { CopilotCitation, CopilotTimelineEntry } from '../../src/contracts/r20'

type Row = Record<string, unknown>

export type CitationAdder = (base: Omit<CopilotCitation, 'id'>) => CopilotCitation | null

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

function clip(text: string, max = 240): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function matchesAnyToken(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const lower = haystack.toLowerCase()
  return tokens.some((tok) => lower.includes(tok))
}

/**
 * Keep the R34 provider path independent. New local-only names, passages and
 * ranking must not change what an explicitly requested model sees.
 */
export function collectProviderLibraryCitations(
  db: DatabaseSync,
  tokens: string[],
  addCitation: CitationAdder,
  timeline: CopilotTimelineEntry[],
  caveats: string[],
): void {
  caveats.push('检索范围已锁定为「我的知识库」（划词高亮、本地导入文档、选题单与收藏文章），不受热榜稀释。')

  // 1) Highlights
  const hlRows = tokens.length > 0
    ? safeRows(
        db,
        `SELECT id, article_url, article_title, quote_text, note, source_label, created_at
         FROM article_highlights
         WHERE ${tokens.map(() => "(LOWER(quote_text) LIKE ? OR LOWER(COALESCE(note, '')) LIKE ? OR LOWER(article_title) LIKE ?)").join(' OR ')}
         ORDER BY updated_at DESC LIMIT 6`,
        tokens.flatMap((t) => [`%${t}%`, `%${t}%`, `%${t}%`]),
      )
    : safeRows(
        db,
        `SELECT id, article_url, article_title, quote_text, note, source_label, created_at
         FROM article_highlights ORDER BY updated_at DESC LIMIT 4`,
      )
  for (const hl of hlRows) {
    const added = addCitation({
      kind: 'highlight',
      title: str(hl.article_title) || '划词摘录',
      excerpt: clip(`${str(hl.quote_text)}${str(hl.note) ? `（笔记：${str(hl.note)}）` : ''}`),
      ...(str(hl.article_url) ? { url: str(hl.article_url) } : {}),
      ...(str(hl.source_label) ? { sourceLabel: str(hl.source_label) } : {}),
      highlightId: str(hl.id),
      observedAt: str(hl.created_at),
      timeBasis: 'unknown',
    })
    if (added && str(hl.created_at)) {
      timeline.push({ at: str(hl.created_at), label: '划词摘录', detail: clip(str(hl.quote_text), 90), citationId: added.id })
    }
  }

  // 2) Local imported docs (PDF / EML / MD / HTML / TXT)
  const docRows = tokens.length > 0
    ? safeRows(
        db,
        `SELECT id, doc_url, title, format, author, CASE WHEN format = 'pdf' THEN NULL ELSE published_at END AS published_at, plain_text, updated_at
         FROM local_imported_docs
         WHERE ${tokens.map(() => "(LOWER(title) LIKE ? OR LOWER(plain_text) LIKE ? OR LOWER(COALESCE(author, '')) LIKE ?)").join(' OR ')}
         ORDER BY updated_at DESC LIMIT 6`,
        tokens.flatMap((t) => [`%${t}%`, `%${t}%`, `%${t}%`]),
      )
    : safeRows(
        db,
        `SELECT id, doc_url, title, format, author, CASE WHEN format = 'pdf' THEN NULL ELSE published_at END AS published_at, plain_text, updated_at
         FROM local_imported_docs ORDER BY updated_at DESC LIMIT 4`,
      )
  for (const doc of docRows) {
    const docId = str(doc.id)
    const fmt = str(doc.format).toUpperCase() || 'DOC'
    const label = str(doc.author) ? `${fmt} · ${str(doc.author)}` : `本地文档 · ${fmt}`
    const added = addCitation({
      kind: 'local_doc',
      title: str(doc.title) || '本地文档',
      excerpt: clip(str(doc.plain_text)),
      url: str(doc.doc_url) || `local-doc://${docId}`,
      sourceLabel: label,
      localDocId: docId,
      observedAt: str(doc.updated_at),
      ...(str(doc.published_at) ? { publishedAt: str(doc.published_at), timeBasis: 'source-published' as const } : { timeBasis: 'unknown' as const }),
    })
    if (added && str(doc.updated_at)) {
      timeline.push({ at: str(doc.updated_at), label: `本地文档(${fmt})`, detail: clip(str(doc.title), 90), citationId: added.id })
    }
  }

  // 3) Dossiers
  const dosRows = tokens.length > 0
    ? safeRows(
        db,
        `SELECT id, title, angle_note, tags_json, updated_at
         FROM topic_dossiers
         WHERE ${tokens.map(() => "(LOWER(title) LIKE ? OR LOWER(COALESCE(angle_note, '')) LIKE ? OR LOWER(COALESCE(tags_json, '')) LIKE ?)").join(' OR ')}
         ORDER BY updated_at DESC LIMIT 4`,
        tokens.flatMap((t) => [`%${t}%`, `%${t}%`, `%${t}%`]),
      )
    : safeRows(db, 'SELECT id, title, angle_note, tags_json, updated_at FROM topic_dossiers ORDER BY updated_at DESC LIMIT 3')
  for (const dos of dosRows) {
    addCitation({
      kind: 'dossier',
      title: str(dos.title) || '选题单',
      excerpt: clip(str(dos.angle_note) || str(dos.title)),
      sourceLabel: '选题单',
      dossierId: str(dos.id),
      observedAt: str(dos.updated_at),
      timeBasis: 'unknown',
    })
  }

  // 4) Saved articles from workspace_state
  const wsRow = safeRow(db, 'SELECT payload, updated_at FROM workspace_state WHERE id = 1')
  if (wsRow && typeof wsRow.payload === 'string') {
    try {
      const parsed = JSON.parse(wsRow.payload) as {
        savedArticles?: Array<{
          url?: string
          title?: string
          excerpt?: string
          note?: string
          tags?: string[]
          sourceLabel?: string
          savedAt?: string
        }>
      }
      let addedSaved = 0
      for (const saved of parsed.savedArticles ?? []) {
        if (!saved?.url || addedSaved >= 4) continue
        const hay = `${saved.title ?? ''} ${saved.excerpt ?? ''} ${saved.note ?? ''} ${(saved.tags ?? []).join(' ')}`
        if (!matchesAnyToken(hay, tokens)) continue
        const excerpt = [saved.note?.trim(), saved.excerpt?.trim()].filter(Boolean).join(' · ')
        const added = addCitation({
          kind: 'article',
          title: saved.title || saved.url,
          excerpt: clip(excerpt || saved.title || saved.url),
          url: saved.url,
          sourceLabel: saved.sourceLabel || '收藏文章',
          observedAt: saved.savedAt || str(wsRow.updated_at),
          timeBasis: 'unknown',
        })
        if (added) addedSaved += 1
      }
    } catch { /* ignore malformed workspace payload */ }
  }
}

/**
 * R34：`dossier` 范围加载指定选题单的全部绑定素材及其关联高亮与本地文档。
 */
export function collectDossierScopeCitations(
  db: DatabaseSync,
  dossierId: string,
  addCitation: CitationAdder,
  timeline: CopilotTimelineEntry[],
  caveats: string[],
): void {
  const cleanId = str(dossierId).trim()
  if (!cleanId) return
  const dossier = safeRow(
    db,
    'SELECT id, title, angle_note, draft_markdown, updated_at FROM topic_dossiers WHERE id = ?',
    [cleanId],
  )
  if (!dossier) {
    caveats.push('未找到指定的选题单，未能加载其绑定素材。')
    return
  }

  caveats.push(`检索范围已锁定为选题单「${str(dossier.title)}」及其绑定素材与关联摘录。`)
  addCitation({
    kind: 'dossier',
    title: str(dossier.title) || '选题单',
    excerpt: clip(str(dossier.angle_note) || str(dossier.draft_markdown) || str(dossier.title)),
    sourceLabel: '选题单主档',
    dossierId: cleanId,
    observedAt: str(dossier.updated_at),
    timeBasis: 'unknown',
  })

  const items = safeRows(
    db,
    `SELECT id, item_kind, entity_id, title, url, excerpt, user_note, added_at
     FROM dossier_items WHERE dossier_id = ? ORDER BY sort_order ASC, added_at ASC LIMIT 20`,
    [cleanId],
  )
  const linkedUrls: string[] = []
  for (const item of items) {
    const kindRaw = str(item.item_kind)
    const entityId = str(item.entity_id)
    const itemUrl = str(item.url)
    if (itemUrl) linkedUrls.push(itemUrl.toLowerCase())
    const excerpt = [str(item.user_note).trim(), str(item.excerpt).trim()].filter(Boolean).join(' · ')

    if (kindRaw === 'highlight') {
      const hl = safeRow(
        db,
        'SELECT id, article_url, article_title, quote_text, note, source_label, created_at FROM article_highlights WHERE id = ?',
        [entityId],
      )
      const added = addCitation({
        kind: 'highlight',
        title: str(hl?.article_title) || str(item.title) || '关联高亮',
        excerpt: clip(str(hl?.quote_text) || excerpt),
        ...(str(hl?.article_url) || itemUrl ? { url: str(hl?.article_url) || itemUrl } : {}),
        ...(str(hl?.source_label) ? { sourceLabel: str(hl?.source_label) } : {}),
        highlightId: str(hl?.id) || entityId,
        observedAt: str(hl?.created_at) || str(item.added_at),
        timeBasis: 'unknown',
      })
      if (added) timeline.push({ at: str(item.added_at), label: '选题单摘录', detail: clip(added.title, 90), citationId: added.id })
      continue
    }

    if (kindRaw === 'local_doc' || itemUrl.startsWith('local-doc://')) {
      const docId = entityId.replace(/^local-doc:\/\//i, '') || itemUrl.replace(/^local-doc:\/\//i, '')
      const doc = safeRow(
        db,
        'SELECT id, doc_url, title, format, author, plain_text, updated_at FROM local_imported_docs WHERE id = ?',
        [docId],
      )
      addCitation({
        kind: 'local_doc',
        title: str(doc?.title) || str(item.title) || '本地文档',
        excerpt: clip(str(doc?.plain_text) || excerpt),
        url: str(doc?.doc_url) || `local-doc://${docId}`,
        sourceLabel: doc ? `本地文档 · ${str(doc.format).toUpperCase()}` : '本地文档',
        localDocId: docId,
        observedAt: str(doc?.updated_at) || str(item.added_at),
        timeBasis: 'unknown',
      })
      continue
    }

    const mappedKind: CopilotCitation['kind'] = kindRaw === 'topic' ? 'topic' : 'article'
    addCitation({
      kind: mappedKind,
      title: str(item.title) || '选题素材',
      excerpt: clip(excerpt || str(item.title)),
      ...(itemUrl ? { url: itemUrl } : {}),
      ...(kindRaw === 'topic' ? { topicId: entityId } : {}),
      sourceLabel: '选题单素材',
      observedAt: str(item.added_at),
      timeBasis: 'unknown',
    })
  }

  // Also pull highlights attached to any URL referenced in the dossier
  for (const urlLower of linkedUrls.slice(0, 6)) {
    const linkedHls = safeRows(
      db,
      `SELECT id, article_url, article_title, quote_text, note, source_label, created_at
       FROM article_highlights WHERE LOWER(normalized_url) = ? OR LOWER(article_url) = ?
       ORDER BY created_at DESC LIMIT 3`,
      [urlLower, urlLower],
    )
    for (const hl of linkedHls) {
      addCitation({
        kind: 'highlight',
        title: str(hl.article_title) || '关联划词',
        excerpt: clip(`${str(hl.quote_text)}${str(hl.note) ? `（笔记：${str(hl.note)}）` : ''}`),
        ...(str(hl.article_url) ? { url: str(hl.article_url) } : {}),
        ...(str(hl.source_label) ? { sourceLabel: str(hl.source_label) } : {}),
        highlightId: str(hl.id),
        observedAt: str(hl.created_at),
        timeBasis: 'unknown',
      })
    }
  }
}
