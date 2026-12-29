import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useState } from 'react'
import type { TopicTimelineResult } from '@/contracts/lifecycle'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'
import { SourceRankSparkline } from './SourceRankSparkline'
import { useI18n } from '@/i18n/useI18n'

type TopicSpreadTimelineProps = {
  revision?: number
  topicId: string
  className?: string
}

/** 头版专题内嵌的跨平台扩散路径时间线 + 可展开单源排名微折线（纯 CSS/SVG）。 */
export function TopicSpreadTimeline({ topicId, className, revision }: TopicSpreadTimelineProps) {
  const { t } = useI18n()
  const requestKey = `${topicId}:${revision ?? 0}`
  const [timelineState, setTimelineState] = useState<{ key: string; timeline: TopicTimelineResult | null }>({
    key: requestKey,
    timeline: null,
  })
  const [expandedState, setExpandedState] = useState<{ key: string; id: string | null }>({ key: requestKey, id: null })
  const timeline = timelineState.key === requestKey ? timelineState.timeline : null
  const expandedSourceId = expandedState.key === requestKey ? expandedState.id : null
  const setExpandedSourceId = (id: string | null) => setExpandedState({ key: requestKey, id })

  useEffect(() => {
    let cancelled = false
    const backend = getPlatformAdapter().backend
    if (!backend.getTopicTimeline) return
    void backend
      .getTopicTimeline(topicId)
      .then((result) => {
        if (!cancelled) setTimelineState({ key: requestKey, timeline: result })
      })
      .catch(() => {
        if (!cancelled) setTimelineState({ key: requestKey, timeline: null })
      })
    return () => {
      cancelled = true
    }
  }, [requestKey, topicId])

  if (!timeline || timeline.hops.length === 0) return null

  const lag = timeline.crossRegionLag
  return (
    <section
      id="topic-spread-timeline"
      aria-label={t('pulse.crossPlatformDiffusionPath')}
      className={cn('mt-4 border-y border-[var(--rule)] py-3', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('pulse.crossPlatformDiffusionPath')}</h2>
        <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
          {timeline.hops.length}{' '}{t('pulse.platformNodes')}{lag && t('pulse.startsMinutesAhead', { v0: lag.fromRegion === 'cn' ? t('channels.domestic') : t('channels.overseas'), lagMinutes: lag.lagMinutes })}
        </span>
      </div>
      <ol className="mt-2.5 flex flex-wrap items-stretch gap-2">
        {timeline.hops.map((hop, index) => {
          const expanded = expandedSourceId === hop.sourceId
          const series = timeline.rankSeriesBySourceId[hop.sourceId] ?? []
          return (
            <li key={hop.platformKey} className="min-w-0">
              <EditorialButton
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedSourceId(expanded ? null : hop.sourceId)}
                variant="plain" className={cn(
 'gn-meta flex items-center gap-1.5 rounded-[var(--r-sm)] border px-2 py-1 text-left ',
 expanded
 ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
 : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
 )}
                title={index === 0 ? hop.title + ' · ' + t('pulse.starterHint') : hop.title}
              >
                <span className="font-semibold text-[var(--ink)]">
                  {index === 0 ? t('pulse.starter') : `+${hop.offsetMinutes}m`}
                </span>
                <span className="max-w-[140px] truncate">{hop.label}</span>
                {hop.bestRank != null && (
                  <span className="tabular-nums text-[var(--ink-subtle)]">#{hop.bestRank}</span>
                )}
              </EditorialButton>
              {expanded && series.length > 0 && (
                <div className="mt-1.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-2">
                  <SourceRankSparkline points={series} />
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {lag && (
        <p className="gn-meta mt-2 text-[var(--ink-subtle)]">{t('pulse.theFirstTransmissionTimeDifference')}{lag.fromRegion === 'cn' ? t('pulse.domesticPlatform') : t('pulse.overseasPlatform')}{t('pulse.appearFirst')}{lag.toRegion === 'cn' ? t('pulse.domesticPlatform') : t('pulse.overseasPlatform')}{t('pulse.relayOffset')}{' '}{lag.lagMinutes}{' '}{t('pulse.minute')}</p>
      )}
    </section>
  )
}
