import { HistoryGuideCard } from '@/components/pulse/HistoryGuideCard'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BurstRadarItem, BurstRadarSnapshot } from '@/contracts/lifecycle'
import type { TopicCategory } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type RadarBoardKey = 'surging' | 'new' | 'cross' | 'lag'

const BOARDS: ReadonlyArray<{ key: RadarBoardKey; label: string; hint: string }> = [
  { key: 'surging', get label() { return tr('pulse.rankingSoars') }, get hint() { return tr('pulse.topicsWithTheBiggestJump') } },
  { key: 'new', get label() { return tr('pulse.newToTheList') }, get hint() { return tr('pulse.newTopicsThatRecentlyEntered') } },
  { key: 'cross', get label() { return tr('pulse.theFastestSpreadAcrossPlatforms') }, get hint() { return tr('pulse.issuesThatCanBeRelayed') } },
  { key: 'lag', get label() { return tr('pulse.firstTimeDifferenceBetweenChina') }, get hint() { return tr('pulse.issuesWithSignificantTimeDifferences') } },
]

type BurstRadarViewProps = {
  revision?: number
  category?: TopicCategory
  onSelectTopic: (topicId: string) => void
  onExplore?: () => void
  className?: string
}

export function BurstRadarView({ category = 'all', onSelectTopic, onExplore, className, revision }: BurstRadarViewProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [snapshot, setSnapshot] = useState<BurstRadarSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [board, setBoard] = useState<RadarBoardKey>('surging')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const backend = getPlatformAdapter().backend
    if (!backend.getBurstRadar) {
      setLoading(false)
      return
    }
    void backend
      .getBurstRadar({ windowHours: 24, category })
      .then((result) => {
        if (cancelled) return
        setSnapshot(result)
        setLoading(false)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : t('pulse.failedToReadOutbreakHot'))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, reloadToken, revision, t])

  const items: BurstRadarItem[] = useMemo(() => {
    if (!snapshot) return []
    if (board === 'surging') return snapshot.surgingTopics
    if (board === 'new') return snapshot.newlyAppearedTopics
    if (board === 'cross') return snapshot.crossPlatformTopics
    return snapshot.crossRegionLagTopics
  }, [snapshot, board])

  const maxIntensity = useMemo(() => {
    if (!snapshot) return 0
    return snapshot.hourlyMatrix.reduce((max, cell) => Math.max(max, cell.intensity), 0)
  }, [snapshot])

  const activeBoard = BOARDS.find((entry) => entry.key === board) ?? BOARDS[0]

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
    <div ref={scrollRef} className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
      <div className="mx-auto max-w-[900px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--rule)] pb-2">
          <div>
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.24hExplosiveHotList')}</h1>
            <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('pulse.zeroAiDeterministicStatistics24')}</p>
          </div>
          <button
            type="button"
            onClick={() => setReloadToken((value) => value + 1)}
            className="gn-meta cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >{t('pulse.recalculate')}</button>
        </div>

        {loading ? (
          <div className="mt-5 grid grid-cols-12 gap-1.5" aria-busy="true">
            {Array.from({ length: 24 }, (_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-[var(--r-xs)] bg-[var(--surface-tint)]" />
            ))}
          </div>
        ) : error ? (
          <div className="mt-4 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
            <p className="gn-body text-[var(--vermilion)]">{error}</p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              className="gn-caption mt-2 cursor-pointer text-[var(--accent)] hover:underline"
            >{t('common.retry')}</button>
          </div>
        ) : snapshot && !maxIntensity && ![snapshot.surgingTopics, snapshot.newlyAppearedTopics, snapshot.crossPlatformTopics, snapshot.crossRegionLagTopics].some((list) => list.length) ? (
          <HistoryGuideCard kind="radar" onAction={onExplore ?? (() => setReloadToken((value) => value + 1))} action={onExplore ? "front" : "retry"} />
        ) : snapshot ? (
          <>
            <section aria-label={t('pulse.24HourThermalStrip')} className="mt-4">
              <div className="flex items-center justify-between">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('pulse.outbreakDistributionByTimePeriod')}</h2>
                <span className="gn-meta text-[var(--ink-subtle)]">{t('pulse.1HourPerGridColor')}</span>
              </div>
              <ul
                className="mt-2 grid list-none gap-1.5 pl-0"
                style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
              >
                {snapshot.hourlyMatrix.map((bucket, index) => {
                  const ratio = maxIntensity > 0 ? bucket.intensity / maxIntensity : 0
                  const emphasized = index % 6 === 0 || bucket.intensity === maxIntensity && maxIntensity > 0
                  const title = t('pulse.newSurgingCrossPlatform', { hourLabel: bucket.hourLabel, newCount: bucket.newCount, surgingCount: bucket.surgingCount, crossPlatformCount: bucket.crossPlatformCount })
                  return (
                    <li
                      key={bucket.hourIso}
                      title={title}
                      className="flex h-14 flex-col items-center justify-end rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-0.5 py-1"
                    >
                      <div
                        className="w-full rounded-[3px]"
                        style={{
                          height: `${Math.max(6, Math.round(ratio * 34))}px`,
                          backgroundColor: bucket.intensity > 0
                            ? `color-mix(in srgb, var(--accent) ${Math.max(14, Math.min(90, bucket.intensity))}%, var(--surface))`
                            : 'var(--rule)',
                        }}
                        aria-hidden
                      />
                      <span className="gn-meta mt-1 text-[12px] tabular-nums text-[var(--ink-subtle)]">
                        {emphasized ? bucket.hourLabel.slice(0, 2) : ''}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>

            <section aria-label={t('pulse.outbreakPerspectiveList')} className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                <div className="flex flex-wrap gap-1.5">
                  {BOARDS.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      aria-pressed={board === entry.key}
                      onClick={() => setBoard(entry.key)}
                      className={cn(
                        'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 transition-colors',
                        board === entry.key
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                      )}
                    >
                      {entry.label}
                    </button>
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
                      <button
                        type="button"
                        onClick={() => onSelectTopic(item.topicId)}
                        className="flex w-full cursor-pointer items-start gap-3 py-2.5 text-left transition-colors hover:text-[var(--accent)]"
                      >
                        <span className="gn-meta mt-0.5 w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="font-editorial block truncate text-[15px] font-semibold text-[var(--ink)]">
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
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={category + ':' + board + ':' + (revision ?? reloadToken)} />
    </div>
  )
}
