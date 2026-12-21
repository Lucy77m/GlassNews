import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { PulseEmptyFeed } from '@/views/pulse/PulseEmptyFeed'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass', () => ({
  GlassButton: ({ children }: { children: ReactNode }) => children,
}))

function adapter(adapterId: SourceAdapterStatus['adapterId'], patch: Partial<SourceAdapterStatus> = {}): SourceAdapterStatus {
  return {
    adapterId, label: adapterId.toUpperCase(), networkTier: 'global', defaultCategory: 'tech',
    enabled: true, hasFullText: false, consecutiveFailures: 0, itemCount: 0, ...patch,
  }
}

const failedSet = () => [
  adapter('hn', { lastError: 'ETIMEDOUT', consecutiveFailures: 1 }),
  adapter('reddit', { lastError: 'proxy connection', consecutiveFailures: 2 }),
  adapter('x'),
  adapter('rss', { enabled: false, lastError: 'disabled-error' }),
  adapter('weibo', { networkTier: 'cn-direct', lastError: 'domestic-error' }),
]
const noop = () => {}
function render(patch: Partial<ComponentProps<typeof PulseEmptyFeed>> = {}) {
  return renderToStaticMarkup(createElement(PulseEmptyFeed, {
    clusters: [], domainFilter: 'all', regionFilter: 'en', showRegions: true, syncing: false,
    networkMode: 'global', adapterStatuses: failedSet(), clearLabel: 'Clear active filter',
    onClear: noop, onSyncAll: noop, onCapture: noop, onOpenSourcesSettings: noop, ...patch,
  }))
}

describe('Pulse empty feed state and network failure reporting', () => {
  it('counts only enabled overseas sources, groups actual failures, and preserves all three exits', () => {
    fixtureSystemUiLocale('en-US')
    const html = render({ onSwitchNetworkMode: noop })
    expect(html).toContain('data-overseas-failure')
    expect(html).toContain('2/3 overseas sources failed')
    expect(html).toContain('ETIMEDOUT')
    expect(html).toContain('proxy connection')
    expect(html).not.toMatch(/disabled-error|domestic-error/)
    expect(html).toContain('Check network &amp; proxy')
    expect(html).toContain('Retry')
    expect(html).toContain('Back to domestic direct')
    expect(render()).not.toContain('Back to domestic direct')
  })

  it('keeps real clamped sync counts ahead of a failure from the previous run', () => {
    fixtureSystemUiLocale('en-US')
    const html = render({
      syncing: true, syncProgress: { phase: 'running', completed: 5, total: 3, networkMode: 'global' },
    })
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Syncing 3/3')
    expect(html).not.toContain('data-overseas-failure')
  })

  it('does not attribute an empty selection to overseas providers if cached overseas clusters exist', () => {
    fixtureSystemUiLocale('en-US')
    const now = '2026-04-01T00:00:00Z'
    const topic: TopicCluster = {
      id: 'evidence-topic', headline: 'Cached overseas item', neutralSummary: '', tags: [], heatIndex: 10,
      temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [],
      sources: [{ id: 'item', url: 'https://example.test/item', platform: 'hn', region: 'en', title: 'Cached overseas item',
        excerpt: '', publishedAt: now, engagementScore: 0, sentiment: 'neutral' }],
      hasDebate: false, hasSwarm: false, updatedAt: now,
    }
    expect(render({ clusters: [topic] })).toContain('Clear active filter')
    expect(render({ clusters: [topic] })).not.toContain('data-overseas-failure')
    expect(render({ showRegions: false })).toContain('Currently offline and no local hotspot cache')
  })
})
