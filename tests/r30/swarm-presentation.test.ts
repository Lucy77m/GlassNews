import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { expect, it } from 'vitest'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { translate } from '@/i18n'
import { SwarmKpiStrip } from '@/views/swarm/SwarmKpiStrip'
import { buildForkChartModel, nearestForkChartPoint } from '@/views/swarm/dual-fork-chart-model'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

type Cohort = SwarmCohortSnapshot['cohorts'][number]
function row(
  id: string, sentiment: number, sharePercent = 100, regionFocus?: Cohort['regionFocus'],
): Cohort {
  return { id, name: id, sharePercent, avgSentiment: sentiment, dominantNarrative: 'Local fixture', x: 0, y: 0, regionFocus }
}
function step(stepHour: number, ...cohorts: Cohort[]): SwarmCohortSnapshot {
  return { stepHour, cohorts, syntheticPosts: [] }
}
function kpis(props: Parameters<typeof SwarmKpiStrip>[0]) {
  const { document } = parseHTML(renderToStaticMarkup(createElement(SwarmKpiStrip, props)))
  return Array.from(document.querySelectorAll('dl > div')).map((cell) =>
    Array.from(cell.children).map((data) => data.textContent),
  )
}

it('keeps the four KPI texts, actual weighted comparison and stable cohort fallback', () => {
  fixtureSystemUiLocale('en-US')
  const baseline = step(24, row('base', 0.1))
  const active = step(24, row('domestic', 0.6, 50, 'cn'), row('overseas', -0.2, 50, 'en'))
  const forked = kpis({ snapshot: active, baseline, isForked: true, inflection: null, currentHour: 24 })
  expect(forked).toHaveLength(4)
  expect(forked.map((cell) => cell[1])).toEqual(['+0.20', '64', '80', '+0.10'])
  expect(forked[0][2]).toBe(translate('en-US', 'aiDesk.benchmark2', { v0: '+0.10', v1: '+0.10' }))
  const tied = step(24, row('Primary', 0.4, 50), row('Secondary', -0.4, 50))
  const stable = kpis({ snapshot: tied, baseline, isForked: false, inflection: { hour: 12, delta: 0.2 }, currentHour: 24 })
  expect(stable.map((cell) => cell[1])).toEqual(['0.00', '64', 'Primar', '+12h'])
})

it('keeps hour-based alignment with out-of-order and partial chart points', () => {
  const baseline = [72, 0, 48, 24].map((hour) => step(hour, row('baseline', hour / 100)))
  const forked = [48, 24].map((hour) => step(hour, row('forked', (hour + 12) / 100)))
  const plot = buildForkChartModel(580, baseline, forked, 24)
  expect(plot.basePts.map(({ hour }) => hour)).toEqual([0, 24, 48, 72])
  expect(plot.forkPts?.map(({ hour }) => hour)).toEqual([24, 48])
  expect(plot.currentSentiment).toBe(0.36)
  expect(plot.diffAreaPath).toMatch(/^M .+ Z$/)
  expect(nearestForkChartPoint(plot.basePts, 225)?.hour).toBe(24)
  const missing = buildForkChartModel(580, baseline, [step(12, row('forked', 0.2)), ...forked], 24)
  expect(missing.diffAreaPath).toBe('')
  expect(missing.forkPts?.map(({ hour }) => hour)).toEqual([12, 24, 48])
  expect(baseline.map(({ stepHour }) => stepHour)).toEqual([72, 0, 48, 24])
})
