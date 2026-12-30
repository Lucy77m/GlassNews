import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.2.0' }, safeStorage: {} }))

import { applyActiveCurationOverrides, listTopicCurationOverrides, mergeTopics, resolveCurationTopicId, revertTopicCuration, splitTopicSource } from '../../electron/backend/topic-curation'
import { addSource, addTopic, countRows, dumpTables, expectSound, NOW, openWorkbench, sourcesOf } from './fixtures'

/** One statement per table that cascades from topics, apart from the moved topic_sources links. */
const HISTORY: Record<string, string> = {
  topic_snapshots: `INSERT INTO topic_snapshots VALUES ('snap', 'A', 'manual', '${NOW}', 1, 1, 0, 0, '["s"]', '')`,
  topic_changes: `INSERT INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, source_ids_json, evidence_quality, created_at)
    VALUES ('chg', 'A', 'x', 'y', 'heat', '变化', '["s"]', 'ok', '${NOW}')`,
  debate_runs: `INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, output_json)
    VALUES ('run', 'A', 'p', 'byok', 'm', 'completed', '${NOW}', '{"summary":"研判"}')`,
  topic_observations: `INSERT INTO topic_observations (seq, topic_id, source_id, board, tier, observed_at, kind, title, eligible)
    VALUES (1, 'A', 's', 'rss', 'cn-direct', '${NOW}', 'title', '观测', 1)`,
  progress_receipts: `INSERT INTO progress_receipts (topic_id, seq, confirmed_at) VALUES ('A', 1, '${NOW}')`,
  evidence_exclusions: `INSERT INTO evidence_exclusions (topic_id, source_id) VALUES ('A', 's')`,
  report_revisions: `INSERT INTO report_revisions (topic_id, source_id, board, observed_at, title, excerpt, url, content_key, recorded_at)
    VALUES ('A', 's', 'rss', '${NOW}', '修订', '', 'https://example.com/s', 'k', '${NOW}')`,
  report_revision_stats: `INSERT INTO report_revision_stats (topic_id, revision_count) VALUES ('A', 1)
    ON CONFLICT(topic_id) DO UPDATE SET revision_count = 1`,
  topic_rumor_state: `INSERT INTO topic_rumor_state (topic_id, updated_at, user_override_state) VALUES ('A', '${NOW}', 'confirmed')`,
}

let db: DatabaseSync
beforeEach(() => { db = openWorkbench() })
afterEach(() => { expectSound(db); db.close() })

const headline = (id: string) => db.prepare('SELECT headline FROM topics WHERE id = ?').get(id)?.headline
const merge = (from: string, to: string, at = NOW) => mergeTopics(db, { sourceTopicId: from, targetTopicId: to }, at)

describe('R43-01 merging never deletes history', () => {
  it.each(Object.keys(HISTORY))('keeps the original topic when it owns %s, and undo restores everything', (table) => {
    addTopic(db, 'A'); addTopic(db, 'B')
    addSource(db, 's', ['A']); addSource(db, 's2', ['B'])
    db.exec(HISTORY[table])
    const { topic_curation_overrides: _none, ...before } = dumpTables(db)
    const result = merge('A', 'B')
    expect(result).toMatchObject({ ok: true, topicId: 'B', keptTopicId: 'A' })
    expect(sourcesOf(db, 'A')).toEqual([])
    expect(sourcesOf(db, 'B')).toEqual(['s', 's2'])
    const { topic_curation_overrides: _merge, topic_sources: _moved, ...during } = dumpTables(db)
    const { topic_sources: _original, ...untouched } = before
    expect(during).toEqual(untouched)
    expect(applyActiveCurationOverrides(db)).toBe(0)
    expect(headline('A')).toBe('议题 A')

    expect(revertTopicCuration(db, result.override!.id, NOW).ok).toBe(true)
    const { topic_curation_overrides: _undone, ...after } = dumpTables(db)
    const byKey = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort()
    expect(byKey(after.topic_sources)).toEqual(byKey(before.topic_sources))
    expect({ ...after, topic_sources: [] }).toEqual({ ...before, topic_sources: [] })
  })

  it('follows a chain of merges to the topic that still collects reports', () => {
    for (const id of ['A', 'B', 'C']) { addTopic(db, id); addSource(db, id.toLowerCase(), [id]) }
    db.exec(HISTORY.debate_runs.replace("'run', 'A'", "'run-a', 'A'"))
    db.exec(HISTORY.debate_runs.replace("'run', 'A'", "'run-b', 'B'"))
    const first = merge('A', 'B', '2026-12-30T08:00:00.000Z')
    const second = merge('B', 'C', '2026-12-30T08:00:01.000Z')
    expect(resolveCurationTopicId(db, 'A', 'new')).toBe('C')
    expect(resolveCurationTopicId(db, 'C', 'new')).toBeNull()
    expect(revertTopicCuration(db, first.override!.id, NOW)).toMatchObject({ ok: false, error: 'curation_conflict' })
    expect(revertTopicCuration(db, second.override!.id, NOW).ok).toBe(true)
    expect(resolveCurationTopicId(db, 'A', 'new')).toBe('B')
    expect(revertTopicCuration(db, first.override!.id, NOW).ok).toBe(true)
    expect(['A', 'B', 'C'].map((id) => sourcesOf(db, id))).toEqual([['a'], ['b'], ['c']])
    expect(countRows(db, 'debate_runs')).toBe(2)
  })

  it('does not merge into or out of a topic that is already merged away', () => {
    for (const id of ['A', 'B', 'C']) { addTopic(db, id); addSource(db, id.toLowerCase(), [id]) }
    db.exec(HISTORY.debate_runs)
    expect(merge('A', 'B').ok).toBe(true)
    const before = dumpTables(db)
    expect(merge('A', 'C')).toEqual({ ok: false, error: 'topic_not_found' })
    expect(merge('C', 'A')).toEqual({ ok: false, error: 'topic_not_found' })
    expect(dumpTables(db)).toEqual(before)
    // Reclustering can give the kept topic a source again. Merging back would make the two merges chase each other.
    addSource(db, 'late', ['A'])
    expect(merge('B', 'A')).toEqual({ ok: false, error: 'curation_conflict' })
    expect(sourcesOf(db, 'B')).toEqual(['a', 'b'])
  })

  it('covers every table that cascades from topics', () => {
    const cascading = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .filter(({ name }) => db.prepare(`PRAGMA foreign_key_list("${name}")`).all().some((key) => key.table === 'topics'))
      .map(({ name }) => String(name)).filter((name) => name !== 'topic_sources').sort()
    expect(Object.keys(HISTORY).sort()).toEqual(cascading)
  })

  it('merges a clean topic and restores its own headline, summary and category without a rebuild', () => {
    addTopic(db, 'A', '原来的标题'); addTopic(db, 'B')
    addSource(db, 's', ['A']); addSource(db, 's2', ['B'])
    const merged = merge('A', 'B')
    expect(merged.ok).toBe(true)
    expect(sourcesOf(db, 'B')).toEqual(['s', 's2'])
    expect(headline('A')).toBeUndefined()
    expect(revertTopicCuration(db, merged.override!.id, NOW).ok).toBe(true)
    expect(db.prepare('SELECT headline, neutral_summary, category, domain_theme, tags_json FROM topics WHERE id = ?').get('A'))
      .toEqual({ headline: '原来的标题', neutral_summary: '原来的标题 摘要', category: 'ai', domain_theme: 'ai', tags_json: '["ai"]' })
    expect(sourcesOf(db, 'A')).toEqual(['s'])
    expect(sourcesOf(db, 'B')).toEqual(['s2'])
  })

  it('keeps the active split when the new topic has gathered its own records', () => {
    addTopic(db, 'A'); addSource(db, 's', ['A']); addSource(db, 's3', ['A'])
    const split = splitTopicSource(db, { topicId: 'A', sourceId: 's' }, NOW)
    db.exec(HISTORY.debate_runs.replace("'A'", `'${split.createdTopicId}'`))
    const before = dumpTables(db)
    expect(revertTopicCuration(db, split.override!.id, NOW)).toMatchObject({ ok: false, error: 'topic_has_history' })
    expect(dumpTables(db)).toEqual(before)
  })

  it('keeps a recreated topic with history when reclustering replays the merge', () => {
    addTopic(db, 'A'); addTopic(db, 'B')
    addSource(db, 's', ['A']); addSource(db, 's2', ['B'])
    expect(merge('A', 'B').ok).toBe(true)
    addTopic(db, 'A')
    db.exec("UPDATE topic_sources SET topic_id = 'A' WHERE source_id = 's'")
    db.exec(HISTORY.debate_runs)
    expect(applyActiveCurationOverrides(db)).toBe(1)
    expect(countRows(db, 'debate_runs')).toBe(1)
    expect(sourcesOf(db, 'B')).toEqual(['s', 's2'])
  })
})

describe('R43-03 curation only moves what it owns', () => {
  it('refuses to split a source that is not in the topic', () => {
    addTopic(db, 'A'); addTopic(db, 'B')
    addSource(db, 's', ['A']); addSource(db, 's2', ['B'])
    const before = dumpTables(db)
    expect(splitTopicSource(db, { topicId: 'A', sourceId: 's2' }, NOW)).toEqual({ ok: false, error: 'source_not_in_topic' })
    expect(dumpTables(db)).toEqual(before)
  })

  it('leaves shared sources in the target when a merge is undone', () => {
    addTopic(db, 'A'); addTopic(db, 'B')
    addSource(db, 'own', ['A']); addSource(db, 'shared', ['A', 'B']); addSource(db, 'other', ['B'])
    const merged = merge('A', 'B')
    expect(sourcesOf(db, 'B')).toEqual(['other', 'own', 'shared'])
    expect(revertTopicCuration(db, merged.override!.id, NOW).ok).toBe(true)
    expect(sourcesOf(db, 'A')).toEqual(['own', 'shared'])
    expect(sourcesOf(db, 'B')).toEqual(['other', 'shared'])
    expect(revertTopicCuration(db, merged.override!.id, NOW)).toMatchObject({ ok: false, error: 'override_not_active' })
  })

  it('undoes chained merges only from the latest one', () => {
    for (const id of ['A', 'B', 'C']) { addTopic(db, id); addSource(db, id.toLowerCase(), [id]) }
    const first = merge('A', 'B', '2026-12-30T08:00:00.000Z')
    const second = merge('B', 'C', '2026-12-30T08:00:01.000Z')
    const before = dumpTables(db)
    expect(revertTopicCuration(db, first.override!.id, NOW)).toMatchObject({ ok: false, error: 'curation_conflict' })
    expect(dumpTables(db)).toEqual(before)
    expect(revertTopicCuration(db, second.override!.id, NOW).ok).toBe(true)
    expect(revertTopicCuration(db, first.override!.id, NOW).ok).toBe(true)
    expect(['A', 'B', 'C'].map((id) => sourcesOf(db, id))).toEqual([['a'], ['b'], ['c']])
    expect(['A', 'B', 'C'].map(headline)).toEqual(['议题 A', '议题 B', '议题 C'])
  })

  it('refuses to split the same source twice from the original topic', () => {
    addTopic(db, 'A'); addSource(db, 's', ['A']); addSource(db, 's3', ['A'])
    expect(splitTopicSource(db, { topicId: 'A', sourceId: 's' }, NOW).ok).toBe(true)
    expect(splitTopicSource(db, { topicId: 'A', sourceId: 's' }, NOW)).toEqual({ ok: false, error: 'source_not_in_topic' })
    expect(listTopicCurationOverrides(db)).toHaveLength(1)
  })

  it('reports missing evidence instead of pretending an old record was undone', () => {
    addTopic(db, 'A'); addTopic(db, 'B'); addSource(db, 's', ['A'])
    const merged = merge('A', 'B')
    db.exec('UPDATE topic_curation_overrides SET payload_json = NULL')
    expect(revertTopicCuration(db, merged.override!.id, NOW)).toMatchObject({ ok: false, error: 'curation_evidence_missing' })
    expect(listTopicCurationOverrides(db)[0].active).toBe(true)
    expect(sourcesOf(db, 'B')).toEqual(['s'])
  })

  it('merges and restores a topic without sources', () => {
    addTopic(db, 'A'); addTopic(db, 'B')
    const merged = merge('A', 'B')
    expect(merged.ok).toBe(true)
    expect(revertTopicCuration(db, merged.override!.id, NOW).ok).toBe(true)
    expect(headline('A')).toBe('议题 A')
  })
})
