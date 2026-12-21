import { DatabaseSync } from 'node:sqlite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TopicChange } from '@/contracts/workspace'
import { mergeTopicChanges, topicChangeFingerprint } from '@/core/topic-change-identity'
import { clusters } from '@/data/mock/clusters'
import { tr } from '@/i18n/runtime'
import { markAllTopicChangesRead, markSingleChangeRead, saveManualTopicSnapshot, setTopicTrackingStatus } from '@/lib/workspace-actions'
import { createWorkspaceFromSeeds, getWatchingTimelineUnreadCounts, sanitizeWorkspace } from '@/lib/workspace-store'
import { TrackedTopicDetail } from '@/views/watchlist/TrackedTopicDetail'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.1' } }))
vi.mock('../../electron/settings-service', async (original) => ({ ...await original<typeof import('../../electron/settings-service')>(), readStoredSettings: () => null }))
const fixture = vi.hoisted(() => ({ db: vi.fn(), sources: vi.fn() }))
vi.mock('../../electron/backend/source-utils', async (original) => ({ ...await original<typeof import('../../electron/backend/source-utils')>(), db: fixture.db }))
vi.mock('../../electron/backend/topic-store', () => ({ sourcesForTopic: fixture.sources }))
import { migrateDatabase } from '../../electron/backend/database'
import { writeSnapshot, listBackendChanges } from '../../electron/backend/snapshots'
import { buildFullWorkspaceBackup } from '../../electron/backup-export'

const instant = '2026-12-21T00:00:00.000Z'
const stamp = new Date(instant)
const row = (overrides: Partial<TopicChange> = {}): TopicChange => ({
  id: 'change_01234567890123456789', topicId: 'alpha', fromSnapshotId: 'from', toSnapshotId: 'to',
  createdAt: instant, kind: 'new_sources', beforeValue: '2 条', afterValue: '4 条', magnitude: 2,
  direction: 'up', sourceIds: ['s1', 's2'], evidenceQuality: 'anchored', summary: '新增 2 条信源', ...overrides,
})

afterEach(() => { vi.useRealTimers(); fixture.db.mockReset(); fixture.sources.mockReset() })

describe('R29 W3 #3: one tracked timeline per occurrence', () => {
  it('reconciles cross-producer, cross-locale rows and keeps read state from either producer', () => {
    const native = row()
    for (const [beforeValue, afterValue] of [['2 items', '4 items'], ['2 個のアイテム', '4 個のアイテム'], ['2개 항목', '4개 항목']]) {
      const local = row({ id: 'local', fromSnapshotId: 'web-from', toSnapshotId: 'web-to',
        sourceIds: ['s2', 's1', 's1'], beforeValue, afterValue, summary: 'Two new sources', readAt: instant })
      expect(topicChangeFingerprint(native)).toBe(topicChangeFingerprint(local))
      expect(mergeTopicChanges([native, local, native])).toEqual([{ ...native, readAt: instant }])
      expect(mergeTopicChanges([local, native])).toEqual([local])
    }
  })

  it('retains distinct evidence, transitions, topics, narratives and later recurrences', () => {
    const original = row()
    const alternatives = [
      row({ sourceIds: ['s3', 's4'] }), row({ beforeValue: '1 条', afterValue: '3 条' }),
      row({ topicId: 'other' }), row({ createdAt: '2026-12-21T00:00:00.001Z' }), row({ kind: 'volume_shift' }),
      ...['First update', 'Different update'].map(summary => row({ kind: 'narrative_shift', sourceIds: [],
        beforeValue: undefined, afterValue: undefined, magnitude: undefined, direction: undefined, summary })),
    ]
    expect(mergeTopicChanges([original, ...alternatives])).toHaveLength(1 + alternatives.length)
  })

  it('acknowledges native-only and duplicate rows without writing another change; scopes bulk by topic', () => {
    const a = row()
    const a2 = row({ id: 'legacy-native-23', kind: 'volume_shift' })
    const b = row({ id: 'change_22222222222222222222', topicId: 'beta' })
    const alias = row({ id: 'old-renderer-change', summary: 'New sources' })
    let ws = setTopicTrackingStatus(setTopicTrackingStatus(createWorkspaceFromSeeds([], [], stamp), 'alpha', 'watching', undefined, stamp), 'beta', 'watching', undefined, stamp)
    ws = { ...ws, changes: [alias] }
    const timeline = () => mergeTopicChanges([a, a2, b, ...ws.changes], ws.backendChangeReadAt)
    expect(getWatchingTimelineUnreadCounts(ws, timeline()).total).toBe(3)
    ws = markSingleChangeRead(ws, a.id, stamp, timeline())
    expect(ws.changes).toEqual([{ ...alias, readAt: instant }])
    expect(markSingleChangeRead(ws, a.id, stamp, timeline())).toBe(ws)
    ws = markAllTopicChangesRead(ws, 'alpha', stamp, timeline())
    expect(markAllTopicChangesRead(ws, 'alpha', stamp, timeline())).toBe(ws)
    ws = sanitizeWorkspace(JSON.parse(JSON.stringify(ws)), [], [], stamp)
    expect(timeline().map(c => [c.topicId, Boolean(c.readAt)])).toEqual([['alpha', true], ['alpha', true], ['beta', false]])
    expect(getWatchingTimelineUnreadCounts(ws, timeline())).toEqual({ byTopic: { beta: 1 }, total: 1 })
    expect(ws.changes).toHaveLength(1)
    expect(mergeTopicChanges([row({ id: 'change_33333333333333333333', createdAt: '2026-12-21T01:00:00Z' })], ws.backendChangeReadAt)[0].readAt).toBeUndefined()
  })

  it('keeps manual checkpoints, but only the native pipeline owns native heat/gap/source additions', () => {
    const cluster = clusters[0]
    const ws = saveManualTopicSnapshot(createWorkspaceFromSeeds([], [], stamp), cluster, stamp).workspace
    const target = { ...cluster, heatIndex: cluster.heatIndex + 10, temperatureGapScore: cluster.temperatureGapScore + 5,
      sources: [...cluster.sources, { ...cluster.sources[0], id: 'later-source' }], temperatureGapLabel: 'New narrative' }
    const later = new Date(stamp.getTime() + 1000)
    const local = saveManualTopicSnapshot(ws, target, later)
    const native = saveManualTopicSnapshot(ws, target, later, 'sqlite')
    expect(local.workspace.changes.map(c => c.kind)).toEqual(expect.arrayContaining(['volume_shift', 'temperature_shift', 'new_sources']))
    expect(native.workspace.changes.map(c => c.kind)).toEqual(['narrative_shift'])
    expect(native.workspace.snapshots).toHaveLength(2)
    const replay = saveManualTopicSnapshot(native.workspace, target, later, 'sqlite')
    expect(replay.changeCount).toBe(0)
    expect(replay.workspace.snapshots).toHaveLength(2)
    const sameMs = saveManualTopicSnapshot(native.workspace, { ...target, temperatureGapLabel: 'Later at same instant' }, later, 'sqlite')
    const states = sameMs.workspace.snapshots
    expect(states).toHaveLength(3)
    expect(states[2].id).not.toBe(states[1].id)
    expect(sameMs.workspace.changes.at(-1)?.toSnapshotId).toBe(states[2].id)
  })

  it('does not collapse real same-millisecond changes in SQLite; repeated writes and legacy duplicate reads are idempotent', () => {
    vi.useFakeTimers()
    vi.setSystemTime(stamp)
    const db = new DatabaseSync(':memory:')
    fixture.db.mockReturnValue(db)
    fixture.sources.mockReturnValue([])
    try {
      db.function('gn_casefold', { deterministic: true }, v => String(v).toLowerCase())
      migrateDatabase(db)
      db.prepare('INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('alpha', 'Test', 'Original', '[]', 0, 0, '', '[]', instant)
      writeSnapshot('alpha', 'feed_sync')
      db.prepare('UPDATE topics SET heat_index=10, temperature_gap_score=4 WHERE id=?').run('alpha')
      writeSnapshot('alpha', 'feed_sync')
      writeSnapshot('alpha', 'source_captured')
      db.prepare('UPDATE topics SET heat_index=1 WHERE id=?').run('alpha')
      writeSnapshot('alpha', 'feed_sync')
      expect(db.prepare('SELECT count(*) AS n FROM topic_snapshots').get()?.n).toBe(3)
      expect(db.prepare('SELECT count(*) AS n FROM topic_changes').get()?.n).toBe(3)
      // Simulate a pre-R29 record with different IDs and a translated summary, already read.
      db.prepare("INSERT INTO topic_changes SELECT 'legacy',topic_id,'otherFrom','otherTo',kind,'old label',before_value,after_value,magnitude,direction,source_ids_json,evidence_quality,created_at,? FROM topic_changes WHERE kind='temperature_shift'").run(instant)
      const visible = listBackendChanges(['alpha'])
      expect(visible).toHaveLength(3)
      expect(visible.find(c => c.kind === 'temperature_shift')?.readAt).toBe(instant)
      expect(visible.filter(c => c.kind === 'volume_shift').map(c => c.afterValue).sort()).toEqual(['1', '10'])
      expect(listBackendChanges([])).toEqual([])
    } finally { db.close() }
  })

  it('does not add private timeline read receipts to a real Backup v4 export', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.function('gn_casefold', { deterministic: true }, v => String(v).toLowerCase())
      migrateDatabase(db)
      const workspace = { ...createWorkspaceFromSeeds([], [], stamp), backendChangeReadAt: { 'test-private-read-receipt': instant } }
      db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify(workspace), instant)
      const exported = buildFullWorkspaceBackup(db)
      expect(exported.data.workspace?.version).toBe(1)
      expect(exported.data.workspace).not.toHaveProperty('backendChangeReadAt')
      expect(JSON.stringify(exported)).not.toContain('test-private-read-receipt')
      expect(String(db.prepare('SELECT payload FROM workspace_state').get()?.payload)).toContain('test-private-read-receipt')
    } finally { db.close() }
  })

  it('renders unread status next to an action label, then neither remains once the event is read', () => {
    const noop = () => {}
    const draw = (readAt?: string) => renderToStaticMarkup(createElement(TrackedTopicDetail, {
      activeTopic: { ...clusters[0], sources: [] }, activeTopicChanges: [row({ readAt })], trackings: {}, unreadCountByTopic: {},
      onSetTrackingStatus: noop, onTogglePin: noop, onSaveSnapshot: noop, onMarkChangeRead: noop, onMarkAllTopicChangesRead: noop,
      onOpenDebate: noop, onSelectClusterInRealtime: noop, onReadSource: noop,
    }))
    const unread = draw()
    expect(unread).toContain('>' + tr('watchlist.unread') + '</span>')
    expect(unread).toContain('>' + tr('modals.markAsRead') + '<')
    expect(draw(instant)).not.toContain('>' + tr('modals.markAsRead') + '<')
  })
})
