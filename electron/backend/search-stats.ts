import type { DatabaseSync } from 'node:sqlite'
import type { SearchDocKind, SearchIndexStats, SearchScope } from '../../src/contracts/r8'
import { getDatabase, type DbRow } from './database'

export const SCOPE_TO_KIND: Record<Exclude<SearchScope, 'all' | 'library'>, SearchDocKind> = {
  topics: 'topic',
  sources: 'source',
  articles: 'article',
  saved: 'saved',
  highlights: 'highlight',
  github: 'github',
  debates: 'debate',
}

const ALL_KINDS: SearchDocKind[] = [
  'topic',
  'source',
  'article',
  'saved',
  'highlight',
  'github',
  'debate',
  'dossier',
  'rumor',
  'weekly_review',
  'directory',
  'comment',
  'local_doc',
  'reading_history',
]

export function getSearchIndexStats(db: DatabaseSync = getDatabase()): SearchIndexStats {
  const byKind: Record<SearchDocKind, number> = {
    topic: 0,
    source: 0,
    article: 0,
    saved: 0,
    highlight: 0,
    github: 0,
    debate: 0,
    dossier: 0,
    rumor: 0,
    weekly_review: 0,
    directory: 0,
    comment: 0,
    local_doc: 0,
    reading_history: 0,
  }
  const rows = db
    .prepare('SELECT kind, COUNT(*) AS cnt FROM search_index_docs GROUP BY kind')
    .all() as DbRow[]
  let totalDocs = 0
  for (const row of rows) {
    const kind = String(row.kind) as SearchDocKind
    const cnt = Number(row.cnt ?? 0)
    if (ALL_KINDS.includes(kind)) {
      byKind[kind] = cnt
      totalDocs += cnt
    }
  }
  const meta = db
    .prepare("SELECT value FROM schema_meta WHERE key = 'search_index_rebuilt_at'")
    .get() as DbRow | undefined

  return {
    totalDocs,
    byKind,
    lastRebuiltAt: typeof meta?.value === 'string' ? meta.value : undefined,
  }
}
