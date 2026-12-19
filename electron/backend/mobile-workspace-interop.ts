import type { DatabaseSync } from 'node:sqlite'
import type { SyncableWorkspaceSlice } from '../../src/core/local-sync-merge-pure'
import { readStoredWorkspace } from '../workspace-service'

export function readDesktopInteropWorkspace(db: DatabaseSync): Record<string, unknown> {
  const state = db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()
  const raw: unknown = state ? JSON.parse(String(state.payload)) : readStoredWorkspace()
  if (raw == null) return { version: 1 }
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid existing desktop workspace')
  return raw as Record<string, unknown>
}

export function readDesktopInteropSlice(raw: Record<string, unknown>): SyncableWorkspaceSlice {
  if (raw.savedArticles !== undefined && !Array.isArray(raw.savedArticles)) {
    throw new Error('Invalid saved articles in existing desktop workspace')
  }
  if (raw.trackings !== undefined
      && (!raw.trackings || typeof raw.trackings !== 'object' || Array.isArray(raw.trackings))) {
    throw new Error('Invalid trackings in existing desktop workspace')
  }
  return {
    savedArticles: (raw.savedArticles ?? []) as SyncableWorkspaceSlice['savedArticles'],
    trackings: (raw.trackings ?? {}) as SyncableWorkspaceSlice['trackings'],
  }
}

export function writeDesktopInteropSlice(
  db: DatabaseSync,
  raw: Record<string, unknown>,
  next: Required<SyncableWorkspaceSlice>,
  now: string,
): void {
  // workspace:get prefers this SQLite row; write it together with the imported library rows.
  const value = JSON.stringify({ ...raw, ...next, updatedAt: now })
  db.prepare(`INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)
    ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`).run(value, now)
  db.exec("INSERT OR REPLACE INTO schema_meta VALUES('search_dirty','1')")
}
