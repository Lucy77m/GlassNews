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
      <BurstRadarHeatStrip buckets={snapshot.hourlyMatrix} maxIntensity={maxIntensity} />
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

export function BurstRadarHeatStrip({ buckets, maxIntensity }: {
  buckets: BurstRadarHourBucket[]
  maxIntensity: number
}) {
  const { t } = useI18n()
  return (
    <section aria-label={t('pulse.24HourThermalStrip')} className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('pulse.outbreakDistributionByTimePeriod')}</h2>
        <span className="gn-meta text-[var(--ink-subtle)]">
          {t('pulse.1HourPerGridColor')}
          {buckets.some(bucket => bucket.intensity === 0) && <> · {t('pulse.r39.emptyHour')}</>}
        </span>
      </div>
      <ul
        className="mt-2 grid list-none gap-1.5 pl-0"
        style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
      >
        {buckets.map((bucket, index) => {
          const ratio = maxIntensity > 0 ? bucket.intensity / maxIntensity : 0
          const emphasized = index % 6 === 0 || bucket.intensity === maxIntensity && maxIntensity > 0
          const title = t('pulse.newSurgingCrossPlatform', { hourLabel: bucket.hourLabel, newCount: bucket.newCount, surgingCount: bucket.surgingCount, crossPlatformCount: bucket.crossPlatformCount })
          return (
            <li
              key={bucket.hourIso}
              title={title}
              className="flex flex-col items-center justify-end rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-0.5 py-1"
            >
              <div
                className="w-full shrink-0 rounded-[3px]"
                style={{
                  height: `${Math.max(6, Math.round(ratio * 34))}px`,
                  backgroundColor: bucket.intensity > 0
                    ? `color-mix(in srgb, var(--accent) ${Math.max(14, Math.min(90, bucket.intensity))}%, var(--surface))`
                    : 'var(--rule)',
                }}
                aria-hidden
              />
              <span className="gn-meta mt-1 min-h-[1lh] tabular-nums text-[var(--ink-subtle)]">
                {emphasized ? bucket.hourLabel.slice(0, 2) : ''}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function BurstRadarBoard({ board, items, onChangeBoard, onSelectTopic }: {
  board: RadarBoardKey
  items: BurstRadarItem[]
  onChangeBoard: (board: RadarBoardKey) => void
  onSelectTopic: (id: string) => void
}) {
  const { t } = useI18n()
  const activeBoard = BOARDS.find((entry) => entry.key === board) ?? BOARDS[0]
  return (
    <section aria-label={t('pulse.outbreakPerspectiveList')} className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
        <div className="flex flex-wrap gap-1.5">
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
 : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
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
            <li key={item.topicId}>
              <EditorialButton
                type="button"
                onClick={() => onSelectTopic(item.topicId)}
                variant="link" className="flex w-full items-start gap-3 py-2.5 text-left hover:text-[var(--accent)]"
              >
                <span className="gn-meta mt-0.5 w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-editorial gn-lead block truncate font-semibold text-[var(--ink)]">
                    {item.headline}
                  </span>
                  <span className="gn-meta mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--ink-subtle)]">
                    <span>{t('modals.heat')}{' '}{Math.round(item.heatIndex)}</span>
                    <span>· {item.platformCount}{' '}{t('pulse.platform')}{' '}{item.sourceCount}{' '}{t('channels.source')}</span>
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
              </EditorialButton>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
