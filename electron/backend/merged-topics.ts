import type { DatabaseSync } from 'node:sqlite'

/**
 * A merged topic that owns analyses, observations or revisions keeps its row, because deleting it would delete them.
 * Without sources it is no longer a story of its own: search and its own page still find it, current lists do not.
 * Undoing the merge gives the sources back, which ends this state without any flag to clear.
 */
const MERGED_AWAY = `SELECT c.from_topic_id FROM topic_curation_overrides c
  WHERE c.kind = 'merge' AND c.active = 1 AND NOT EXISTS (SELECT 1 FROM topic_sources m WHERE m.topic_id = c.from_topic_id)`

/** SQL condition for lists of current topics. `column` is a fixed name from the caller's query, never input. */
export function withoutMergedTopics(db: DatabaseSync, column: string): string {
  try {
    return db.prepare(`${MERGED_AWAY} LIMIT 1`).get() ? `${column} NOT IN (${MERGED_AWAY})` : '1'
  } catch {
    // Older test libraries have no curation table.
    return '1'
  }
}

export function isMergedAway(db: DatabaseSync, topicId: string): boolean {
  return Boolean(db.prepare(`${MERGED_AWAY} AND c.from_topic_id = ? LIMIT 1`).get(topicId))
}
