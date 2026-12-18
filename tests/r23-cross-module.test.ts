import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (data: Buffer) => data.toString('utf8'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  buildCachedCommentsDigest,
  buildEvidenceGuardrails,
} from '../electron/backend/prompt-guardrails'
import {
  listRelatedTopicsForRepo,
  listTrackedReleaseHighlights,
} from '../electron/backend/github-topic-links'

const nowIso = '2026-12-18T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r23-w6-'))
})

afterEach(() => {
  rmSync(stub.root, { recursive: true, force: true })
})

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

describe('R23 Wave W6 · prompt guardrails and GitHub topic links', () => {
  it('always injects R18 de-dup first-hand priority into guardrails', () => {
    const text = buildEvidenceGuardrails({})
    expect(text).toContain('R18 已去重')
    expect(text).toContain('第一手来源')
    expect(text).not.toContain('待证传闻')
    expect(text).not.toContain('已辟谣')
  })

  it('injects rumor risk instructions for unverified and debunked states', () => {
    const text = buildEvidenceGuardrails({ unverifiedCount: 2, debunkedCount: 1 })
    expect(text).toContain('2 条待证传闻')
    expect(text).toContain('传闻待证 · 未经独立核实')
    expect(text).toContain('1 条已辟谣传闻')
  })

  it('isolates cached public comment digest and caps at 15 items', () => {
    const comments = Array.from({ length: 20 }, (_, index) => ({ author: `u${index}`, body: `body-${index}`, likeCount: index }))
    const digest = buildCachedCommentsDigest(comments)
    expect(digest.split('\n').filter(Boolean)).toHaveLength(15)
    const text = buildEvidenceGuardrails({ cachedComments: comments })
    expect(text).toContain('与模拟推演严格隔离')
    expect(text).toContain('不代表事实结论')
    expect(text).toContain('body-0')
    expect(text).not.toContain('body-19')
  })

  it('sanitizes control chars and newlines inside cached comment bodies', () => {
    const digest = buildCachedCommentsDigest([{ body: 'line1\nline2\t<b>x</b>' }])
    expect(digest).toContain('line1 line2')
    expect(digest).not.toContain('\n')
  })

  it('aggregates tracked repo release highlights and related local topics', () => {
    const db = freshDb()
    try {
      db.prepare(
        `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
         VALUES ('openai/whisper', ?, '[]', '', '[]', ?)`,
      ).run(
        JSON.stringify({ name: 'openai/whisper', stars: 100 }),
        JSON.stringify([
          { id: 'r1', title: 'v2.0.0', url: 'https://github.com/openai/whisper/releases/v2.0.0', date: nowIso },
          { id: 'r2', title: 'v1.9.0', url: 'https://github.com/openai/whisper/releases/v1.9.0', date: nowIso },
        ]),
      )
      db.prepare(
        `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
         VALUES ('t-whisper', 'OpenAI Whisper 发布新版本', '', '[]', 66, 0, '', '[]', 0, 0, ?, 'ai')`,
      ).run(nowIso)
      db.prepare(
        `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
         VALUES ('t-unrelated', '足球联赛战报', '', '[]', 30, 0, '', '[]', 0, 0, ?, 'sports')`,
      ).run(nowIso)

      const highlights = listTrackedReleaseHighlights(db)
      expect(highlights.map((item) => item.tag)).toEqual(['v2.0.0', 'v1.9.0'])
      expect(highlights[0]?.fullName).toBe('openai/whisper')

      const related = listRelatedTopicsForRepo('openai/whisper', db)
      expect(related.map((topic) => topic.topicId)).toContain('t-whisper')
      expect(related.map((topic) => topic.topicId)).not.toContain('t-unrelated')

      expect(listRelatedTopicsForRepo('', db)).toEqual([])
    } finally {
      db.close()
    }
  })
})
