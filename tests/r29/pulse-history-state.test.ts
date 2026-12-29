import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import type { BurstRadarItem, BurstRadarSnapshot } from '@/contracts/lifecycle'
import type { TopicProgress, TrendBucket } from '@/contracts/progress'
import { translate } from '@/i18n'
import { BurstRadarContent } from '@/views/pulse/BurstRadarBoards'
import { EntityArchiveSearchRail } from '@/views/pulse/EntityArchiveSearchRail'
import { ProgressTrendPicker } from '@/views/pulse/ProgressTrendPicker'
import { isBurstRadarHistoryEmpty, shouldGuideProgress } from '@/views/pulse/pulse-history-state'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

const noOp = () => {}
const time = '2026-12-21T00:00:00Z'
const ui = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  parseHTML('<html><body>' + renderToStaticMarkup(element) + '</body></html>').document

const radar = (): BurstRadarSnapshot => ({
  generatedAt: time, windowHours: 24,
  hourlyMatrix: [{ hourLabel: '00:00', hourIso: time, intensity: 0, newCount: 0, surgingCount: 0, crossPlatformCount: 0 }],
  surgingTopics: [], newlyAppearedTopics: [], crossPlatformTopics: [], crossRegionLagTopics: [],
})
const topic: TopicProgress = { topicId: 'test', headline: 'Original fixture', version: 1, latestAt: time }
const radarItem: BurstRadarItem = {
  topicId: topic.topicId, headline: topic.headline, firstSeenAt: time, updatedAt: time,
  heatIndex: 42, sourceCount: 3, platformCount: 2, lifecycleBadges: ['new'], maxRankDelta: 0,
}
const bucket = (patch: Partial<TrendBucket> = {}): TrendBucket => ({
  start: time, end: '2026-12-22T00:00:00Z', observed: false, successful: 0, failed: 0,
  active: 0, discovered: 0, platforms: 0, sources: 0, topics: [], ...patch,
})

describe('R29 history views keep honest cold-start boundaries after decomposition', () => {
  it('radar loading/error/missing never pretend to be observed empty; the empty result offers exploration or retry', () => {
    fixtureSystemUiLocale('en-US')
    const props: ComponentProps<typeof BurstRadarContent> = {
      loading: false, error: null, snapshot: radar(), board: 'surging',
      onChangeBoard: noOp, onSelectTopic: noOp, onRetry: noOp,
    }
    const render = (patch: Partial<typeof props>) => ui(createElement(BurstRadarContent, { ...props, ...patch }))
    const loading = render({ loading: true })
    expect(loading.querySelector('[aria-busy=true]')?.children).toHaveLength(24)
    expect(loading.querySelector('[data-history-guide]')).toBeNull()
    expect(render({ error: 'exact radar error' }).body.textContent).toContain('exact radar error')
    expect(render({ error: 'exact radar error' }).querySelector('[data-history-guide]')).toBeNull()
    expect(render({ snapshot: null }).body.textContent).toBe('')
    expect(render({}).querySelector('[data-history-guide=radar] button')?.textContent).toBe(translate('en-US','common.retry'))
    expect(render({ onExplore: noOp }).querySelector('[data-history-guide=radar] button')?.textContent).toBe(translate('en-US','r29.guide.openFront'))
  })

  it('keeps an active radar when any board has a story or the hourly strip has activity', () => {
    fixtureSystemUiLocale('zh-CN')
    expect(isBurstRadarHistoryEmpty(radar(), 8)).toBe(false)
    const snapshot = { ...radar(), newlyAppearedTopics: [radarItem] }
    expect(isBurstRadarHistoryEmpty(snapshot, 0)).toBe(false)
    const render = (board: 'surging' | 'new') => ui(createElement(BurstRadarContent, {
      loading: false, error: null, snapshot, board, onRetry: noOp, onChangeBoard: noOp, onSelectTopic: noOp,
    }))
    const emptyBoard = render('surging')
    expect(emptyBoard.querySelector('[data-history-guide]')).toBeNull()
    expect(emptyBoard.body.textContent).toContain(translate('zh-CN','pulse.thereIsNoSuchOutbreak'))
    const newBoard = render('new')
    expect(newBoard.body.textContent).toContain('Original fixture')
    expect(newBoard.body.textContent).toContain('新上榜')
    expect(newBoard.querySelectorAll('button[aria-pressed]')).toHaveLength(4)
  })

  it('catch-up never replaces the active, failure, exclusion, or paginated view with onboarding', () => {
    const input = { mode: 'catch-up' as const, loading: false, failed: false, excludedOnly: false, topicCount: 0 }
    expect(shouldGuideProgress(input)).toBe(true)
    const stillWorking = [{ loading: true }, { failed: true }, { selected: topic }, { excludedOnly: true }, { before: 10 }, { topicCount: 1 }]
    for (const patch of stillWorking) expect(shouldGuideProgress({ ...input, ...patch })).toBe(false)
  })

  it('trend waits for data, ignores unobserved numerals, and preserves actual failures as evidence', () => {
    const input = { mode: 'trend' as const, loading: false, failed: false, excludedOnly: false, topicCount: 0 }
    expect(shouldGuideProgress(input)).toBe(false)
    expect(shouldGuideProgress({ ...input, trend: { buckets: [bucket({ active: 100 })] } })).toBe(true)
    for (const data of [{ active: 1 }, { sources: 1 }, { failed: 1 }]) {
      expect(shouldGuideProgress({ ...input, trend: { buckets: [bucket({ observed: true, ...data })] } })).toBe(false)
    }
  })

  it('the trend day control shows meters only for observed periods', () => {
    fixtureSystemUiLocale('en-US')
    const unobserved = bucket({ start: '2026-12-20T00:00:00Z' })
    const observed = bucket({ observed: true, active: 5, sources: 2, failed: 1 })
    const view = ui(createElement(ProgressTrendPicker, {
      trend: { buckets: [unobserved, observed] }, selectedDay: observed.start, days: 7,
      dateLabel: date => date, onDaysChange: noOp, onDayChange: noOp,
    }))
    expect(view.querySelectorAll('meter')).toHaveLength(1)
    expect(view.querySelector('meter')?.getAttribute('value')).toBe('5')
    expect(view.querySelector('button[title="' + translate('en-US','pulse.r16.noCoverage') + '"]')?.textContent).toContain('—')
  })

  it('days without observation do not stretch the meters of observed days', () => {
    fixtureSystemUiLocale('en-US')
    const view = ui(createElement(ProgressTrendPicker, {
      trend: { buckets: [bucket({ active: 170 }), bucket({ start: '2026-12-22T00:00:00Z', observed: true, active: 57 })] },
      selectedDay: '', days: 7, dateLabel: date => date, onDaysChange: noOp, onDayChange: noOp,
    }))
    expect(view.querySelector('meter')?.getAttribute('max')).toBe('57')
  })

  it('entity search still renders the real query and both categories of local candidate buttons', () => {
    fixtureSystemUiLocale('en-US')
    const view = ui(createElement(EntityArchiveSearchRail, {
      inputRef: { current: null }, query: 'Entity One', entity: 'Entity One', days: 30,
      candidateEntities: ['Entity One'], hotEntities: ['Entity Two'], onSearch: noOp,
      onQueryChange: noOp, onDaysChange: noOp, selectEntity: noOp, profile: null, onExport: noOp, onAddToMainline: noOp,
    }))
    expect(view.querySelector('input[type=search]')?.getAttribute('value')).toBe('Entity One')
    const labels = Array.from(view.querySelectorAll('button'), button => button.textContent)
    expect(labels).toContain('Entity One')
    expect(labels).toContain('Entity Two')
  })
})
