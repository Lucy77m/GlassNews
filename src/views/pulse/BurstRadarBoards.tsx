import { HeatChartCard } from './HeatChartCard'
import { peakHour } from './pulse-heat-summary'
import { CATEGORY_THEMES } from '@/lib/cluster-metrics'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BurstRadarHourBucket, BurstRadarItem, BurstRadarSnapshot } from '@/contracts/lifecycle'
import { HistoryGuideCard } from '@/components/pulse/HistoryGuideCard'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { isBurstRadarHistoryEmpty } from './pulse-history-state'

const SNAPSHOT_BY_BOARD = {
  surging: 'surgingTopics',
  new: 'newlyAppearedTopics',
  cross: 'crossPlatformTopics',
  lag: 'crossRegionLagTopics',
} as const

export type RadarBoardKey = keyof typeof SNAPSHOT_BY_BOARD

export function BurstRadarContent({ loading, error, snapshot, board, onChangeBoard, onSelectTopic, onExplore, onRetry }: {
  loading: boolean
  error: string | null
  snapshot: BurstRadarSnapshot | null
  board: RadarBoardKey
  onChangeBoard: (board: RadarBoardKey) => void
  onSelectTopic: (id: string) => void
  onExplore?: () => void
  onRetry: () => void
}) {
  const { t } = useI18n()
  if (loading) return (
    <div className="mt-5 grid grid-cols-12 gap-1.5" aria-busy="true">
      {Array.from({ length: 24 }, (_, index) => (
        <div key={index} className="h-14 animate-pulse rounded-[var(--r-sm)] bg-[var(--surface-tint)]" />
      ))}
    </div>
  )
  if (error) return (
    <div className="mt-4 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
      <p className="gn-body text-[var(--vermilion)]">{error}</p>
      <button
        type="button"
        onClick={onRetry}
        className="gn-caption mt-2 cursor-pointer text-[var(--accent)] hover:underline"
      >{t('common.retry')}</button>
    </div>
  )
  if (!snapshot) return null
  const maxIntensity = snapshot.hourlyMatrix.reduce((max, cell) => Math.max(max, cell.intensity), 0)
  if (isBurstRadarHistoryEmpty(snapshot, maxIntensity)) return (
    <HistoryGuideCard kind="radar" onAction={onExplore ?? onRetry} action={onExplore ? 'front' : 'retry'} />
  )
  return (
    <>
      <BurstRadarHeatStrip buckets={snapshot.hourlyMatrix} />
      <BurstRadarBoard board={board} items={snapshot[SNAPSHOT_BY_BOARD[board]]}
        onChangeBoard={onChangeBoard} onSelectTopic={onSelectTopic} />
    </>
  )
}

const BOARDS: ReadonlyArray<{ key: RadarBoardKey; label: string; hint: string }> = [
  { key: 'surging', get label() { return tr('pulse.rankingSoars') }, get hint() { return tr('pulse.topicsWithTheBiggestJump') } },
  { key: 'new', get label() { return tr('pulse.newToTheList') }, get hint() { return tr('pulse.newTopicsThatRecentlyEntered') } },
  { key: 'cross', get label() { return tr('pulse.theFastestSpreadAcrossPlatforms') }, get hint() { return tr('pulse.issuesThatCanBeRelayed') } },
  { key: 'lag', get label() { return tr('pulse.firstTimeDifferenceBetweenChina') }, get hint() { return tr('pulse.issuesWithSignificantTimeDifferences') } },
]

export function BurstRadarHeatStrip({ buckets }: { buckets: BurstRadarHourBucket[] }) {
  const { t, locale } = useI18n()
  const peak = peakHour(buckets)
  if (!peak) return <p className="gn-ui mt-3">{t('pulse.r39.emptyHour')}</p>
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true }).format(new Date(peak.hourIso))
  const note = [t('r40.hourHint'), buckets.some(b => !b.intensity) && t('pulse.r39.emptyHour')].filter(Boolean).join(' · ')
  return <HeatChartCard label={t('pulse.24HourThermalStrip')} note={note} peak={peak.hourIso}
    heading={t('r40.peak', { time, n: peak.newCount })}
    bars={buckets.map((b, i) => ({
      id: b.hourIso, tick: i % 3 ? '' : b.hourLabel.slice(0, 2), value: b.intensity, missing: !b.intensity,
      label: t('pulse.newSurgingCrossPlatform', { hourLabel: b.hourLabel, newCount: b.newCount,
        surgingCount: b.surgingCount, crossPlatformCount: b.crossPlatformCount }),
    }))} />
}

export function BurstRadarBoard({ board, items, onChangeBoard, onSelectTopic }: {
  board: RadarBoardKey
  items: BurstRadarItem[]
  onChangeBoard: (board: RadarBoardKey) => void
  onSelectTopic: (id: string) => void
}) {
  const { t } = useI18n()
  const maxHeat = Math.max(1, ...items.map(item => item.heatIndex))
  const activeBoard = BOARDS.find((entry) => entry.key === board) ?? BOARDS[0]
  return (
    <section aria-label={t('pulse.outbreakPerspectiveList')} className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
        <div className="flex flex-wrap gap-1 rounded-[var(--r-md)] bg-[var(--segment-track)] p-1">
          {BOARDS.map((entry) => (
            <EditorialButton
              key={entry.key}
              type="button"
              aria-pressed={board === entry.key}
              onClick={() => onChangeBoard(entry.key)}
              variant="plain" className={cn(
 'gn-meta rounded-[var(--r-sm)] border px-2.5 py-1 ',
 board === entry.key
 ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
 : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]',
 )}
            >
              {entry.label}
            </EditorialButton>
          ))}
        </div>
        <span className="gn-meta text-[var(--ink-subtle)]">{activeBoard?.hint}</span>
      </div>

      {items.length === 0 ? (
        <p className="gn-body mt-6 text-center text-[var(--ink-muted)]">{t('pulse.thereIsNoSuchOutbreak')}</p>
      ) : (
        <ol className="mt-2 divide-y divide-[var(--rule)]">
          {items.map((item, index) => (
            <li key={item.topicId} className="gn-ranking" data-cat={item.category ?? 'hot'}>
              <EditorialButton
                type="button"
                onClick={() => onSelectTopic(item.topicId)}
                variant="link" className="flex w-full items-start gap-3 py-2.5 text-left hover:text-[var(--accent)]"
              >
                <span className="gn-lead font-editorial w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="gn-meta shrink-0 text-[var(--gn-k)]">{CATEGORY_THEMES[item.category ?? 'hot'].label}</span>
                    <span className="font-editorial gn-lead block truncate font-semibold text-[var(--ink)]" title={item.headline}>
                      {item.headline}
                    </span>
                  </span>
                  <span className="gn-facts gn-meta mt-1">
                    {item.originLabel && <span>{t('pulse.firstRelease')}{' '}{item.originLabel}</span>}
                    {item.lifecycleBadges.includes('new') && <span className="text-[var(--accent)]">{t('r29.pulse.newListing')}</span>}
                    {item.maxRankDelta > 0 && (
                      <span className="tabular-nums text-[var(--pine)]">↑{item.maxRankDelta}</span>
                    )}
                    {item.spreadMinutes != null && (
                      <span className="tabular-nums">{t('pulse.lastStick')}{item.spreadMinutes}m</span>
                    )}
                    {item.crossRegionLagMinutes != null && (
                      <span className="tabular-nums">{t('pulse.timeDifferenceBetweenChinaAnd')}{' '}{item.crossRegionLagMinutes}m</span>
                    )}
                  </span>
                </span>
                <span className="gn-meta mt-1 shrink-0 tabular-nums text-[var(--ink-subtle)]">{t('r42.heat.reach', { platforms: item.platformCount, sources: item.sourceCount })}</span>
                <span className="gn-heat-track" aria-hidden><span style={{ width: (item.heatIndex / maxHeat * 100) + '%' }} /></span>
                <span className="gn-ui w-8 text-right font-semibold tabular-nums text-[var(--ink)]"><span className="sr-only">{t('modals.heat')}</span>{Math.round(item.heatIndex)}</span>
              </EditorialButton>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
