import type { DatabaseSync } from 'node:sqlite'
import type { AudioPlaybackState } from '../../src/contracts/r21'
import { getDatabase, type DbRow } from './database'

export interface RecentAudioStatesOptions {
  kind?: 'podcast' | 'article' | 'all'
  limit?: number
}

function rowToState(row: DbRow): AudioPlaybackState {
  return {
    audioUrl: String(row.audio_url ?? ''),
    kind: row.kind === 'podcast' ? 'podcast' : 'article',
    positionSec: Math.max(0, Number(row.position_sec ?? 0) || 0),
    durationSec: Math.max(0, Number(row.duration_sec ?? 0) || 0),
    rate: Number(row.rate ?? 1) || 1,
    updatedAt: String(row.updated_at ?? ''),
  }
}

/** 读取 `audio_playback_state` 的最近断点，供听读队列抽屉一键续播。 */
export function listRecentAudioPlaybackStates(
  options?: RecentAudioStatesOptions,
  dbInstance?: DatabaseSync,
): AudioPlaybackState[] {
  const db = dbInstance ?? getDatabase()
  const kind = options?.kind === 'podcast' || options?.kind === 'article' ? options.kind : 'all'
  const limitRaw = Number(options?.limit)
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 8
  try {
    const rows = kind === 'all'
      ? (db
          .prepare('SELECT * FROM audio_playback_state ORDER BY updated_at DESC LIMIT ?')
          .all(limit) as DbRow[])
      : (db
          .prepare('SELECT * FROM audio_playback_state WHERE kind = ? ORDER BY updated_at DESC LIMIT ?')
          .all(kind, limit) as DbRow[])
    return rows.map(rowToState).filter((state) => state.audioUrl.length > 0)
  } catch {
    return []
  }
}

export function removeAudioPlaybackState(
  audioUrl: string,
  dbInstance?: DatabaseSync,
): { ok: boolean } {
  const url = String(audioUrl ?? '').trim().slice(0, 1024)
  if (!url) return { ok: false }
  const db = dbInstance ?? getDatabase()
  try {
    const res = db.prepare('DELETE FROM audio_playback_state WHERE audio_url = ?').run(url)
    return { ok: Number(res.changes ?? 0) > 0 }
  } catch {
    return { ok: false }
  }
}
