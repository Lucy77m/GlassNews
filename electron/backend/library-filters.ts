import type { DatabaseSync } from 'node:sqlite'
import { normalizeReadUrl, toUrlReadKey } from '../../src/lib/read-state-keys'
import type { LibraryRecord } from './library-records'
import type { SearchOperators } from './search-operators'

export interface LibraryFilters {
  operators?: SearchOperators
  cutoff?: string | null
  excludeUrl?: string
  excludeTopicId?: string
}

function urlKey(input?: string) {
  const raw = input?.trim() ?? ''
  return normalizeReadUrl(raw) || raw.split('#')[0]!.replace(/\/+$/, '').toLowerCase()
}

function matchesDomain(url: string, domain: string) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === domain || host.endsWith('.' + domain)
  } catch {
    return false
  }
}

export function libraryFilter(db: DatabaseSync, options: LibraryFilters) {
  const { operators = {}, cutoff, excludeTopicId } = options
  const excluded = urlKey(options.excludeUrl)
  const dossierItems = excluded || excludeTopicId
    ? db.prepare('SELECT item_kind, entity_id, url FROM dossier_items WHERE dossier_id = ?')
    : undefined
  const read = operators.unread
    ? db.prepare('SELECT 1 FROM read_items WHERE item_key IN (?, ?, ?) LIMIT 1')
    : undefined
  const commented = operators.has === 'comment'
    ? new Set(db.prepare('SELECT DISTINCT target_id FROM external_comment_cache').all().map((row) => row.target_id))
    : undefined
  const since = cutoff ? Date.parse(cutoff) : null
  return (record: LibraryRecord) => {
    const { id, url = '', kind } = record
    if (since !== null && !(Date.parse(record.publishedAt || record.observedAt) >= since)) return false
    if (operators.platform && record.platform?.toLowerCase() !== operators.platform) return false
    if (operators.domain && !matchesDomain(url, operators.domain)) return false
    if (operators.tag || operators.entity) {
      const tags = record.fields.find(([field]) => field === 'tag')?.[1].toLowerCase() ?? ''
      if (operators.tag && !tags.includes(operators.tag.toLowerCase())) return false
      if (operators.entity && ![record.title, id, tags].some((value) => value.toLowerCase().includes(operators.entity!.toLowerCase()))) return false
    }
    if (read?.get('topic:' + id, 'url:' + url, toUrlReadKey(url))) return false
    if (commented && !commented.has(id) && !(url && commented.has(url))) return false
    if (excluded && (urlKey(url) === excluded || urlKey(record.normalizedUrl) === excluded)) return false
    if (kind === 'dossier' && dossierItems) {
      const items = dossierItems.all(id)
      if (items.length && items.every((item) =>
        (excludeTopicId && item.item_kind === 'topic' && item.entity_id === excludeTopicId) ||
        (excluded && urlKey(String(item.url ?? '')) === excluded),
      )) return false
    }
    return true
  }
}
