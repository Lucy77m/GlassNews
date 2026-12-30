import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import type { DatabaseSync } from 'node:sqlite'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceQualityReport } from '@/contracts/provenance'

const stub = vi.hoisted(() => ({ quality: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.2.0' }, safeStorage: {} }))
vi.mock('@/platform/provenance-bridge', () => {
  const bridge = { getSourceQuality: stub.quality }
  return { getProvenanceBridge: () => bridge }
})

import { SourceQualityPanel } from '@/components/settings/sections/sources/SourceQualityPanel'
import { translate } from '@/i18n'
import { cloneDefaultSettings } from '@/settings/defaults'
import { getProgressEvidence, listExcludedTopics, progressScope } from '../../electron/backend/progress'
import { buildSourceQualityReport } from '../../electron/backend/source-quality'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'
import { addSource, addTopic, NOW, openWorkbench } from './fixtures'

let db: DatabaseSync
beforeEach(() => { db = openWorkbench() })
afterEach(() => { if (db.isOpen) db.close() })

describe('R43-26 every listed exclusion can be undone', () => {
  const observe = (sourceId: string, index: number, tier = 'global') => db.prepare(`INSERT INTO topic_observations
    (topic_id, source_id, observed_at, board, tier, kind, title, eligible) VALUES ('t', ?, ?, 'rss', ?, 'title', ?, 1)`)
    .run(sourceId, new Date(Date.parse(NOW) + index * 1000).toISOString(), tier, `标题 ${index}`)
  const exclude = (sourceId: string) => db.prepare("INSERT INTO evidence_exclusions VALUES ('t', ?)").run(sourceId)
  const scope = (networkMode = 'global') => progressScope({ sources: { networkMode } }, {}, true)
  const undoable = (networkMode?: string) => [...new Set(getProgressEvidence(db, 't', scope(networkMode))
    .filter((row) => row.excluded).map((row) => row.sourceId))].sort()
  beforeEach(() => {
    addTopic(db, 't')
    for (const id of ['old', 'older', 'live']) addSource(db, id, ['t'])
  })

  it.each([98, 99, 100, 101, 250])('keeps the entry behind %i newer observations', (newer) => {
    observe('older', 0); observe('old', 1); observe('old', 2)
    for (let index = 0; index < newer; index += 1) observe('live', 10 + index)
    exclude('old'); exclude('older')
    expect(listExcludedTopics(db, scope())).toHaveLength(1)
    expect(undoable()).toEqual(['old', 'older'])
    const rows = getProgressEvidence(db, 't', scope())
    expect(rows.filter((row) => !row.excluded)).toHaveLength(Math.min(newer, 100))
    expect(rows.map((row) => row.seq)).toEqual(rows.map((row) => row.seq).sort((a, b) => b - a))
    if (newer >= 100) expect(rows.filter((row) => row.excluded).map((row) => row.title)).toEqual(['标题 2', '标题 0'])
    db.exec("DELETE FROM evidence_exclusions WHERE source_id = 'old'")
    expect(undoable()).toEqual(['older'])
  })

  it('does not reveal a source hidden by the domestic network setting', () => {
    observe('old', 0)
    observe('older', 1, 'cn-direct')
    for (let index = 0; index < 120; index += 1) observe('live', 10 + index, 'cn-direct')
    exclude('old'); exclude('older')
    expect(undoable('cn-direct')).toEqual(['older'])
    expect(undoable('global')).toEqual(['old', 'older'])
  })
})

describe('R43-27 source quality tells failure from an empty library', () => {
  const report = () => buildSourceQualityReport(db, {}, {}, new Date(NOW))
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  afterEach(() => { vi.restoreAllMocks() })

  it('reports a real empty library and normal figures without a warning', () => {
    expect(report()).toMatchObject({ sources: [], summary: { A: 0, B: 0, C: 0 } })
    addSource(db, 'a')
    expect(report().summary).toEqual({ A: 1, B: 0, C: 0 })
    expect(report()).not.toHaveProperty('unavailable')
  })

  it('fails instead of showing zeros when the main query fails', () => {
    addSource(db, 'a')
    db.exec('ALTER TABLE source_provenance RENAME TO away')
    expect(report).toThrow(/source_provenance/)
    db.exec('ALTER TABLE away RENAME TO source_provenance')
    expect(report().summary).toEqual({ A: 1, B: 0, C: 0 })
  })

  it.each([['observation_runs', 'runs'], ['source_adapters_state', 'health'], ['article_cache', 'readability']])(
    'gives no grade while %s cannot be read', (table, gap) => {
      addSource(db, 'a')
      db.exec(`PRAGMA foreign_keys = OFF; DROP TABLE ${table}`)
      const result = report()
      expect(result.unavailable).toEqual([gap])
      expect(result.summary).toBeUndefined()
      expect(result.sources).toHaveLength(1)
      expect(result.sources[0]).not.toHaveProperty('qualityGrade')
      expect(result.sources[0].totalItems).toBe(1)
      if (gap === 'runs') expect(result.sources[0]).not.toHaveProperty('failureRate')
    })

  describe('panel', () => {
    let root: Root
    let host: HTMLElement
    const t = (key: string) => translate('zh-CN', key as never)
    const good = { generatedAt: NOW, windowDays: 30, suggestedPrimaryDomains: [], summary: { A: 1, B: 0, C: 0 }, sources: [{
      platform: 'rss', sourceLabel: '某报', totalItems: 3, reprintCount: 0, reprintRatio: 0, primaryClueCount: 0, primaryClueRatio: 0,
      rumorItems: 0, confirmedCount: 0, debunkedCount: 0, consecutiveFailures: 0, failureRate: 0, qualityGrade: 'A', qualityScore: 96,
    }] } as SourceQualityReport
    beforeEach(async () => {
      fixtureSystemUiLocale('zh-CN')
      const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
      vi.stubGlobal('document', document)
      vi.stubGlobal('window', window)
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      stub.quality.mockReset()
      host = document.getElementById('root')!
      const { createRoot } = await import('react-dom/client')
      root = createRoot(host)
    })
    afterEach(async () => { await act(() => root.unmount()); vi.unstubAllGlobals() })
    const show = () => act(async () => { root.render(createElement(SourceQualityPanel, { settings: cloneDefaultSettings() })) })
    const press = (label: string) => act(async () => {
      const button = [...host.querySelectorAll('button')].find((item) => item.textContent === label)!
      button.dispatchEvent(new window.Event('click', { bubbles: true }))
    })

    it('shows a failure, recovers on retry, and keeps the last result when a later refresh fails', async () => {
      stub.quality.mockRejectedValueOnce(new Error('locked'))
      await show()
      expect(host.textContent).toContain(t('r43.quality.failed'))
      expect(host.textContent).not.toContain(t('r18.quality.empty'))
      expect(host.querySelector('[data-quality-grade]')).toBeNull()
      stub.quality.mockResolvedValueOnce(good)
      await press(t('common.retry'))
      expect(host.textContent).not.toContain(t('r43.quality.failed'))
      expect(host.textContent).toContain('某报')
      stub.quality.mockRejectedValueOnce(new Error('locked'))
      await press(t('r18.common.refresh'))
      expect(host.textContent).toContain(t('r43.quality.showingLast'))
      expect(host.textContent).toContain('某报')
    })

    it('says which results are ungraded and keeps the empty state for a library without articles', async () => {
      stub.quality.mockResolvedValueOnce({ ...good, summary: undefined, unavailable: ['runs'], sources: good.sources.map(({ qualityGrade: _, qualityScore: __, ...row }) => row) })
      await show()
      expect(host.textContent).toContain(t('r43.quality.ungraded'))
      expect(host.querySelector('[data-quality-grade="A"] dd')?.textContent).toBe('—')
      stub.quality.mockResolvedValueOnce({ ...good, sources: [] })
      await press(t('r18.common.refresh'))
      expect(host.textContent).toContain(t('r18.quality.empty'))
      expect(host.textContent).not.toContain(t('r43.quality.partial'))
    })
  })
})
