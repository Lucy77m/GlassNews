import type { DatabaseSync } from 'node:sqlite'

export interface TopicReference { table: string; column: string }

/** Tables whose rows disappear with a topic. The schema decides, so later tables are covered as well.
 * topic_sources is left out because curation moves those links itself. */
export function listTopicReferences(db: DatabaseSync): TopicReference[] {
  const references: TopicReference[] = []
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()) {
    const table = String(name)
    if (table === 'topic_sources') continue
    for (const key of db.prepare('SELECT "table" AS parent, "from" AS child FROM pragma_foreign_key_list(?)').all(table)) {
      if (key.parent === 'topics') references.push({ table, column: String(key.child) })
    }
  }
  return references
}

/** The rumor engine recomputes its own verdict from the sources, so only a reader's override is a record. */
const RECOMPUTED: Record<string, string> = {
  topic_rumor_state: ' AND (user_override_state IS NOT NULL OR user_override_note IS NOT NULL)',
}

/** Names of the tables that still hold records of this topic. */
export function topicDependents(db: DatabaseSync, topicId: string, references = listTopicReferences(db)): string[] {
  return references
    .filter(({ table, column }) => db.prepare(`SELECT 1 FROM "${table}" WHERE "${column}" = ?${RECOMPUTED[table] ?? ''} LIMIT 1`).get(topicId))
    .map(({ table }) => table)
}
