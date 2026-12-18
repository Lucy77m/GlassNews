import { statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { trimDiagnostics } from './r24-schema'

const statements = new WeakMap<DatabaseSync, Map<string, ReturnType<DatabaseSync['prepare']>>>()
function statement(db:DatabaseSync,sql:string) {
  let cache=statements.get(db)
  if (!cache) { cache=new Map(); statements.set(db,cache) }
  const query=cache.get(sql) ?? db.prepare(sql)
  cache.set(sql,query)
  return query
}

export function recordEvent(db: DatabaseSync, kind: string, severity = 'info') {
  // No exception messages, user input, URLs or paths cross this boundary.
  statement(db,'INSERT INTO stability_events(id,kind,severity,created_at) VALUES (?,?,?,?)')
    .run(randomUUID(),kind,severity,new Date().toISOString())
  trimDiagnostics(db)
}

export function getHealthSummary(db: DatabaseSync, path: string, startupMs?: number, lastSyncMs?: number, recordSnapshot = true) {
  const bytes = (file: string) => statSync(file,{throwIfNoEntry:false})?.size ?? 0
  const dbBytes = bytes(path)
  const walBytes = bytes(path+'-wal')

  const counts: Record<string, number> = {}
  for (const { name } of statement(db,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (typeof name === 'string' && /^[a-zA-Z0-9_]+$/.test(name)) {
      const query=statement(db,`SELECT count(*) n FROM "${name}"`)

      counts[name] = Number(query.get()?.n)
    }
  }
  const {rss,heapUsed} = process.memoryUsage()
  const rssMb = Math.round(rss/1048576)
  if (recordSnapshot) {
    statement(db,'INSERT INTO health_snapshots VALUES (?,?,?,?,?,?,?,?,?)').run(
      randomUUID(),new Date().toISOString(),dbBytes,walBytes,JSON.stringify(counts),
      rssMb,heapUsed/1048576,startupMs ?? null,lastSyncMs ?? null)
    trimDiagnostics(db)
  }
  const trend = statement(db,'SELECT db_bytes+wal_bytes AS size FROM health_snapshots ORDER BY taken_at DESC,rowid DESC LIMIT 40')
    .all().reverse().map(row=>Number(row.size))
  const events = statement(db,'SELECT kind,severity,created_at FROM stability_events ORDER BY created_at DESC,rowid DESC LIMIT 12')
    .all().map(row=>({kind:String(row.kind),time:String(row.created_at),severity:String(row.severity)}))
  return {dbBytes,walBytes,counts,trend,events,rssMb}
}
