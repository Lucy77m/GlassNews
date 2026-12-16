import { useEffect, useState } from 'react'
import type { TopicTimelineResult } from '@/contracts/lifecycle'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'
import { SourceRankSparkline } from './SourceRankSparkline'

type TopicSpreadTimelineProps = {
  topicId: string
  className?: string
}

/** 头版专题内嵌的跨平台扩散路径时间线 + 可展开单源排名微折线（纯 CSS/SVG）。 */
export function TopicSpreadTimeline({ topicId, className }: TopicSpreadTimelineProps) {
  const [timeline, setTimeline] = useState<TopicTimelineResult | null>(null)
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setTimeline(null)
    setExpandedSourceId(null)
    const backend = getPlatformAdapter().backend
    if (!backend.getTopicTimeline) return
    void backend
      .getTopicTimeline(topicId)
      .then((result) => {
        if (!cancelled) setTimeline(result)
      })
      .catch(() => {
        if (!cancelled) setTimeline(null)
      })
    return () => {
      cancelled = true
    }
  }, [topicId])

  if (!timeline || timeline.hops.length === 0) return null

  const lag = timeline.crossRegionLag
  return (
    <section
      id="topic-spread-timeline"
      aria-label="跨平台扩散路径"
      className={cn('mt-4 border-y border-[var(--rule)] py-3', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">跨平台扩散路径</h2>
        <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
          {timeline.hops.length} 个平台节点
          {lag && ` · ${lag.fromRegion === 'cn' ? '国内' : '海外'}首发领先 ${lag.lagMinutes} 分钟`}
        </span>
      </div>
      <ol className="mt-2.5 flex flex-wrap items-stretch gap-2">
        {timeline.hops.map((hop, index) => {
          const expanded = expandedSourceId === hop.sourceId
          const series = timeline.rankSeriesBySourceId[hop.sourceId] ?? []
          return (
            <li key={hop.platformKey} className="min-w-0">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedSourceId(expanded ? null : hop.sourceId)}
                className={cn(
                  'gn-meta flex cursor-pointer items-center gap-1.5 rounded-[var(--r-sm)] border px-2 py-1 text-left transition-colors',
                  expanded
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                )}
                title={hop.title}
              >
                <span className="font-semibold text-[var(--ink)]">
                  {index === 0 ? '首发' : `+${hop.offsetMinutes}m`}
                </span>
                <span className="max-w-[140px] truncate">{hop.label}</span>
                {hop.bestRank != null && (
                  <span className="tabular-nums text-[var(--ink-subtle)]">#{hop.bestRank}</span>
                )}
              </button>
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
        <p className="gn-meta mt-2 text-[var(--ink-subtle)]">
          中外首发传导时差：{lag.fromRegion === 'cn' ? '国内平台' : '海外平台'}率先出现，
          {lag.toRegion === 'cn' ? '国内平台' : '海外平台'}接力偏移 {lag.lagMinutes} 分钟。
        </p>
      )}
    </section>
  )
}
