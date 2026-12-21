import type { DatabaseSync, StatementSync } from 'node:sqlite'

interface TableQueryCache {
  version: StatementSync
  cookie: number
  batches: StatementSync[]
}

const connections = new WeakMap<DatabaseSync, TableQueryCache>()

/** Reuse query plans, not row counts: a normal INSERT is visible on the next call. */
export function getHealthTableCounts(db: DatabaseSync): Record<string, number> {
  let cache = connections.get(db)
  if (!cache) {
    cache = { version: db.prepare('PRAGMA main.schema_version'), cookie: -1, batches: [] }
    connections.set(db, cache)
  }
  const cookie = Number(cache.version.get()?.schema_version)
  if (cookie !== cache.cookie) {
    const tables = db.prepare("SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map((row) => row.name).filter((name): name is string => typeof name === 'string' && /^[a-zA-Z0-9_]+$/.test(name))
    const batches: StatementSync[] = []
    for (let offset = 0; offset < tables.length; offset += 64) {
      const expressions = tables.slice(offset, offset + 64).map((name) =>
        `(SELECT count(*) FROM main."${name}") AS "${name}"`)
      batches.push(db.prepare(`SELECT ${expressions.join(',')}`))
    }
    cache.batches = batches
    cache.cookie = cookie
  }
  const counts: Record<string, number> = Object.create(null)
  for (const query of cache.batches) {
    const row = query.get()
    if (row) Object.assign(counts, row)
  }
  return counts
}
