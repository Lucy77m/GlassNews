import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { capsules, clusters } from '@/data/mock'
import type { SourceItem } from '@/contracts/glassnews'
import { enabledNewsstandEntries, filterNewsstandChannels, type ChannelEntry } from '@/lib/channel-directory'
import { markListReadWithUndo } from '@/lib/mark-list-read'
import { getClusterReadKeys } from '@/lib/read-state-keys'
import { groupNewsstandEntries, newsstandUpdatedAt } from '@/lib/newsstand-sections'
import {
  activateReaderTabInDeck, addReaderTab, clearReaderTabsInDeck, createReaderTab, getReaderTabsSnapshot,
  openReaderTabInDeck, replaceActiveReaderTab, replaceReaderTabInDeck, resetReaderTabsForTests,
} from '@/lib/reader-tabs'
import { dismissToast, getToast } from '@/lib/toast-store'
import { filterCapsulesByDomain } from '@/lib/workspace-filters'
import { AiDeskView } from '@/views/ai-desk/AiDeskView'

const source = (id: string): SourceItem => ({ ...clusters[0].sources[0], id, title: id, url: 'https://example.test/' + id })
const channel = (key: string, lastUpdatedAt?: string): ChannelEntry => ({
  key, id: 'rss', label: key, kind: 'media', category: 'tech', region: 'cn',
  badgeText: key, hasError: false, itemCount: 1, lastUpdatedAt,
})
const t0 = '2026-12-01T00:00:00Z'
const t1 = '2026-12-02T00:00:00Z'
afterEach(() => { resetReaderTabsForTests(); dismissToast() })

describe('R29 independent review domain', () => {
  it('renders all review capsules even if the hotspot/swarm pool is empty', () => {
    const fixture = { ...capsules[0], id: 'r29-orphan', clusterId: 'missing', claim: 'R29 isolated ledger fixture' }
    const noop = () => {}, idle = async () => {}
    const props: ComponentProps<typeof AiDeskView> = {
      tab: 'ledger', capsules: [], clusters: [], ledgerCapsules: [fixture], activeCluster: null,
      ledgerClusters: [], ledgerQueueFilter: 'all', ledgerQueueToken: 0, showDueBanner: false,
      debateRuns: [], debateRunning: false, hasAiProvider: false, swarmStepHour: 6, swarmBacktest: [],
      swarmRunner: { runs: [], forks: [], activeRun: null, baselineRun: null, selectedRunId: '',
        running: false, stageLabel: '', depth: 'quick', slot: { ready: false, providerId: '', model: '', kind: 'ollama', baseUrl: '' },
        tokensUsed: 0, tokenBudget: 0, usageEstimated: false, setDepth: noop, selectRun: noop,
        startBaseline: idle, startFork: idle, abort: idle, removeRun: idle, reload: idle },
      onOpenSwarm: noop, onSwarmInterview: noop, onApplySuggestedSwarmModel: noop, onOpenModelSettings: noop,
      onGoRealtime: noop, onExpandRightRail: noop, onSelectCluster: noop, onResetDomain: noop, onSaveCapsule: noop,
      onRunDebate: noop, onRestoreDebateRun: noop, onMuteReminders7d: noop, onVerifyCapsule: noop, onSnoozeCapsule: noop,
      onResumeCapsule: noop, onDeleteCapsule: noop, onCorrectDueDate: noop, onToast: noop,
    }
    const rendered = renderToStaticMarkup(createElement(AiDeskView, props))
    expect(rendered).toContain('R29 isolated ledger fixture')
    expect(rendered).toMatch(/<option value="all" selected=""/)
    expect(rendered).toContain('<option value="finance"')
  })
  it('only the selected review domain restricts historical capsules; all retains missing clusters', () => {
    const local = ['ai', 'finance'].map((domain, i) => ({ ...clusters[i], domainTheme: domain as 'ai' | 'finance' }))
    const ledger = [...local.map((c, i) => ({ ...capsules[0], id: String(i), clusterId: c.id })),
      { ...capsules[0], id: 'archived', clusterId: 'unavailable' }]
    expect(filterCapsulesByDomain(ledger, local, 'finance').map(c => c.id)).toEqual(['1'])
    expect(filterCapsulesByDomain(ledger, local, 'all')).toEqual(ledger)
  })
})

describe('R29 mark current list and undo', () => {
  it('includes watched rows and the one-source URL; restores only newly-read keys after a 5s offer', () => {
    const fixtures = [{ id: 'watched', sources: [source('article')] }, { id: 'already', sources: [] }]
    const keys = fixtures.flatMap(getClusterReadKeys)
    const read = { hydrated: true, readKeys: new Set(['topic:already']), markManyRead: vi.fn(), markManyUnread: vi.fn() }
    markListReadWithUndo([...keys, 'topic:watched'], read, 'Done', 'Undo')
    const expected = ['topic:watched', 'url:https://example.test/article']
    expect(read.markManyRead).toHaveBeenCalledExactlyOnceWith(expected)
    expect(getToast()).toMatchObject({ message: 'Done', actionLabel: 'Undo', durationMs: 5000 })
    getToast()?.onAction?.()
    expect(read.markManyUnread).toHaveBeenCalledExactlyOnceWith(expected)
  })
  it('does not toast or write while hydrating or if no keys would change', () => {
    const read = { hydrated: false, readKeys: new Set(['topic:already']), markManyRead: vi.fn(), markManyUnread: vi.fn() }
    markListReadWithUndo(['topic:unread'], read, 'Done', 'Undo')
    markListReadWithUndo(['topic:already', 'not-a-key'], { ...read, hydrated: true }, 'Done', 'Undo')
    expect(read.markManyRead).not.toHaveBeenCalled()
    expect(getToast()).toBe(null)
  })
})

describe('R29 article tab intent', () => {
  it('normal clicks reuse the selected slot; explicit new-tab opens a separate article, close all clears', () => {
    replaceReaderTabInDeck(source('A')); replaceReaderTabInDeck(source('B'))
    expect(getReaderTabsSnapshot().tabs.map(t => t.title)).toEqual(['B'])
    const C = openReaderTabInDeck(source('C'))
    activateReaderTabInDeck(getReaderTabsSnapshot().tabs[0].id)
    replaceReaderTabInDeck(source('D'))
    expect(getReaderTabsSnapshot().tabs.map(t => t.title)).toEqual(['D', 'C'])
    replaceReaderTabInDeck(source('C'))
    expect(getReaderTabsSnapshot().activeId).toBe(C.id)
    clearReaderTabsInDeck()
    expect(getReaderTabsSnapshot()).toEqual({ tabs: [], activeId: null })
  })
  it('scopes local source IDs to their article; path case differs, hash-only URLs share their tab', () => {
    const a = source('Article'), b = { ...source('article'), id: a.id }
    const tabA = createReaderTab(a)
    const added = addReaderTab([tabA], tabA.id, b)
    expect(added.tabs).toHaveLength(2)
    expect(replaceActiveReaderTab(added.tabs, added.activeId, { ...a, url: a.url + '#footer' }).activeId).toBe(tabA.id)
  })
  it('at six, evicts the oldest non-active tab even after in-place replacement rearranges ages', () => {
    const tabs = ['A','B','C','D','E','F'].map((k, i) => createReaderTab(source(k), new Date(1000 * i).toISOString()))
    const after = replaceActiveReaderTab(tabs, tabs[0].id, source('G'), t0)
    const split = addReaderTab(after.tabs, after.tabs[1].id, source('H'), t1)
    expect(split.tabs).toHaveLength(6)
    expect(split.replacedId).toBe(tabs[2].id)
    expect(split.tabs.map(tab => tab.title)).toEqual(['G','B','D','E','F','H'])
  })
})

describe('R29 newsstand count and independent sections', () => {
  it('includes enabled subscriptions only once; region/category views do not change the count', () => {
    const a = channel('A'), b = { ...channel('B'), region: 'global' as const }
    const directory = { entries: [a], pinned: [a], customSubscriptions: [a, b], groups: [] }
    expect(enabledNewsstandEntries(directory).map(e => e.key)).toEqual(['A','B'])
    expect(filterNewsstandChannels(directory, 'all').map(e => e.key)).toEqual(['A','B'])
    expect(filterNewsstandChannels(directory, 'all', 'global').map(e => e.key)).toEqual(['B'])
  })
  it('preserves manual pin order, never repeats pins, and places new stories before stale or undated feeds', () => {
    const entries = [channel('Pin1'), channel('Stale', t1), channel('New'), channel('Empty', t1), channel('Pin2')]
    const previews = {
      Stale: { platform: 'rss' as const, items: [], itemCount: 9, lastUpdatedAt: t0 },
      New: { platform: 'rss' as const, items: [{ ...source('fresh'), publishedAt: t0, sourceUpdatedAt: t1 }], itemCount: 1 },
      Empty: { platform: 'rss' as const, items: [], itemCount: 0 },
    }
    const split = groupNewsstandEntries(entries, ['Pin2','Pin1','Pin1','missing'], previews)
    expect(split.pinned.map(e => e.key)).toEqual(['Pin2','Pin1'])
    expect(split.latest.map(e => e.key)).toEqual(['New','Stale','Empty'])
    expect(newsstandUpdatedAt(entries[3], previews.Empty)).toBeNull()
  })
})
