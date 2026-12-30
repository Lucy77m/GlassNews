import type { GitHubRelease, GitHubRepo } from '../../src/contracts/github'

export type TrackColumn = 'repo_json' | 'tags_json' | 'release_ids_json' | 'unread_json'
export interface StoredTrackColumns {
  key: string
  repo_json: string
  tags_json: string
  release_ids_json: string | null
  unread_json: string
}

export interface ReadTrack {
  repo: GitHubRepo
  tags: string[]
  releaseIds: string[] | null
  unread: GitHubRelease[]
  /** Columns that could not be read. Their stored text is left alone. */
  damaged: TrackColumn[]
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const optional = (record: Json, keys: string[], check: (value: unknown) => boolean) =>
  keys.every((key) => record[key] == null || check(record[key]))

function isRepo(value: unknown): value is GitHubRepo {
  return isObject(value) && isText(value.name) && value.name.trim() !== '' &&
    optional(value, ['description', 'language', 'license', 'updatedAt', 'branch'], isText) &&
    optional(value, ['stars', 'forks', 'gain'], Number.isFinite) &&
    optional(value, ['topics'], isTextList)
}

function isReleaseList(value: unknown): value is GitHubRelease[] {
  return Array.isArray(value) && value.every((release) => isObject(release) &&
    (isText(release.id) || isText(release.title)) && optional(release, ['id', 'title', 'url', 'date', 'notes'], isText))
}

/** Reads one tracked repository. A damaged column falls back to something harmless and is named in `damaged`. */
export function readTrack(row: StoredTrackColumns): ReadTrack {
  const damaged: TrackColumn[] = []
  const read = <T>(column: TrackColumn, accepts: (value: unknown) => value is T, fallback: T): T => {
    let value: unknown
    try {
      value = JSON.parse(String(row[column]))
    } catch { /* Reported as damaged below. */ }
    if (accepts(value)) return value
    damaged.push(column)
    return fallback
  }
  return {
    repo: read('repo_json', isRepo, { name: row.key, description: '', stars: 0 }),
    tags: read('tags_json', isTextList, []),
    releaseIds: row.release_ids_json == null ? null : read('release_ids_json', isTextList, []),
    unread: read('unread_json', isReleaseList, []),
    damaged,
  }
}

/** Says which record and which column is wrong, or nothing when every record is sound. */
export function describeDamagedTrack(rows: StoredTrackColumns[]): string | undefined {
  for (const [index, row] of rows.entries()) {
    const { damaged } = readTrack(row)
    if (damaged.length) return `第 ${index + 1} 条 GitHub 追踪（${row.key}）的 ${damaged.join('、')} 内容损坏`
  }
  return undefined
}
