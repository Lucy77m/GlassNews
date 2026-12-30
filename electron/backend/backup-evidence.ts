import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { sanitizeBackupUrl } from '../backup-sanitize'
import { remapHistoryRows, type IdMaps } from './backup-remap'
import { collectProtectedEntities } from './storage-maintenance'

type Row = Record<string, SQLInputValue>
const tables = ['topics','sources','topic_sources','topic_snapshots','topic_changes','topic_identity_map','feed_sources'] as const
export type Evidence = Record<typeof tables[number], Row[]>
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export function manifest(data: object) {
  return Object.fromEntries(Object.entries(data).map(([key,value]) =>
    [key, [Array.isArray(value) ? value.length : 1, hash(JSON.stringify(value))]]))
}

export function exportEvidence(db: DatabaseSync, cleanUrl: (url:string)=>string): Evidence {
  const p = collectProtectedEntities(db)
  const ids = JSON.stringify([...p.topicIds])
  const all = (sql: string, ...args: string[]) => db.prepare(sql).all(...args) as Row[]
  const byTopic = ' IN (SELECT value FROM json_each(?))'
  const links = all('SELECT * FROM topic_sources WHERE topic_id'+byTopic, ids)
  const sourceIds = new Set([...p.sourceIds,...links.map(row => String(row.source_id))])
  const sources = all('SELECT * FROM sources WHERE id'+byTopic,JSON.stringify([...sourceIds]))
  for (const row of sources) {
    row.url = cleanUrl(String(row.url))
    row.raw_payload = '{}'
    row.article_cached = 0
  }
  return {
    topics: all('SELECT * FROM topics WHERE id'+byTopic,ids),
    sources, topic_sources: links,
    topic_snapshots: all('SELECT * FROM topic_snapshots WHERE topic_id'+byTopic,ids),
    topic_changes: all('SELECT * FROM topic_changes WHERE topic_id'+byTopic,ids),
    topic_identity_map: all('SELECT * FROM topic_identity_map'),
    feed_sources: all('SELECT * FROM feed_sources WHERE source_id'+byTopic,JSON.stringify([...sourceIds])),
  }
}

export function validateEvidence(e: Evidence) {
  for (const table of tables) {
    if (!Array.isArray(e?.[table])) throw Error('备份缺少 '+table)
    const ids = new Set<string>()
    for (const row of e[table]) {
      const key = table==='topic_sources'||table==='feed_sources'
        ? JSON.stringify([row.topic_id ?? row.feed_id,row.source_id])
        : table==='topic_identity_map' ? row.legacy_id : row.id
      if (!key || typeof key !== 'string' || ids.has(key)) throw Error('重复或无效记录 '+table)
      ids.add(key)
    }
  }
  const topics = new Set(e.topics.map(t=>t.id))
  const sources = new Set(e.sources.map(t=>t.id))
  for (const link of [...e.topic_sources,...e.topic_changes,...e.topic_snapshots]) {
    if (!topics.has(link.topic_id)) throw Error('缺少专题')
  }
  for (const link of [...e.topic_sources,...e.feed_sources]) if (!sources.has(link.source_id)) throw Error('缺少关联来源')
}

export function orderRuns<T extends {id:string,parent_run_id:string|null,topic_id:string}>(runs:T[]) {
  const pending = new Map(runs.map(r=>[r.id,r]))
  const done = new Map<string,T>()
  if (pending.size !== runs.length) throw Error('推演记录重复')
  while (pending.size) {
    const before = pending.size
    for (const [id,r] of pending) {
      if (r.parent_run_id && done.get(r.parent_run_id)?.topic_id !== r.topic_id) continue
      pending.delete(id)
      done.set(id,r)
    }
    if (before === pending.size) throw Error('推演父记录缺失、跨专题或循环引用')
  }
  return [...done.values()]
}

/**
 * Finds backup records whose id already belongs to different content here, and gives each a new id. The id depends
 * only on the record, so restoring the same backup again lands on the same copies instead of adding more.
 */
export function conflicts(db: DatabaseSync, e: Evidence): IdMaps {
  const maps: IdMaps = { topics: new Map(), sources: new Map(), snapshots: new Map(), changes: new Map() }
  const rename = (kind: keyof IdMaps, row: Row) =>
    maps[kind].set(String(row.id), String(row.id) + '_restored_' + hash(JSON.stringify(row)).slice(0, 16))
  const find = (table: string) => {
    const lookup = db.prepare('SELECT * FROM ' + table + ' WHERE id=?')
    return (row: Row) => lookup.get(row.id) as Row | undefined
  }

  const storedSource = find('sources')
  for (const row of e.sources) {
    const old = storedSource(row)
    // Exported addresses are cleaned, so the stored one is compared in the same form.
    if (old && (old.title !== row.title || old.excerpt !== row.excerpt ||
      (old.url !== row.url && sanitizeBackupUrl(String(old.url)) !== row.url))) rename('sources', row)
  }
  const storedTopic = find('topics')
  for (const row of e.topics) {
    const old = storedTopic(row)
    if (old && old.headline !== row.headline) rename('topics', row)
  }
  // History of a renamed topic always gets its own ids. Anything else is compared as it would be stored.
  const { snapshotRow, changeRow } = remapHistoryRows(maps)
  const compareHistory = (kind: 'snapshots' | 'changes', table: 'topic_snapshots' | 'topic_changes', asStored: (row: Row) => Row) => {
    const stored = find(table)
    for (const row of e[table]) {
      const old = stored(row)
      const incoming = asStored(row)
      if (maps.topics.has(String(row.topic_id)) || (old && Object.keys(incoming).some((key) => old[key] !== incoming[key]))) rename(kind, row)
    }
  }
  compareHistory('snapshots', 'topic_snapshots', snapshotRow)
  compareHistory('changes', 'topic_changes', changeRow)
  return maps
}

export function insertEvidence(db:DatabaseSync,e:Evidence) {
  db.exec('DELETE FROM topic_identity_map')
  for (const table of tables) {
    const columns = db.prepare('PRAGMA table_info('+table+')').all().map(r=>String(r.name))
    const stmt = db.prepare('INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+') ON CONFLICT DO NOTHING')
    for (const row of e[table]) {
      if (table==='sources') {
        row.raw_payload='{}'
        const duplicate=db.prepare('SELECT id FROM sources WHERE content_hash=?').get(row.content_hash)
        if (duplicate && duplicate.id!==row.id) row.content_hash=hash(String(row.id)+String(row.content_hash))
      }
      stmt.run(...columns.map(c => row[c] === undefined ? (c === 'ai_circle_tier' ? 'none' : null) : row[c] ?? null))
    }
  }
}
