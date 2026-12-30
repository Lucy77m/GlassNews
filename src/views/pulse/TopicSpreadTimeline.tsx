import { SourceMark } from '@/components/common/SourceMark'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useState } from 'react'
import type { TopicTimelineResult } from '@/contracts/lifecycle'
import { getPlatformAdapter } from '@/platform'
import type { TopicCluster } from '@/contracts/glassnews'
import { RankSparklinePopover } from '@/components/pulse/RankSparklinePopover'
import type { PulseViewProps } from './pulse-types'
import { spreadNodes } from './spread-nodes'
import { SourceRankSparkline } from './SourceRankSparkline'
import { useI18n } from '@/i18n/useI18n'

type TopicSpreadTimelineProps = {
  revision?: number
  cluster: TopicCluster
  calmMode?: boolean
  onOpenChannels: PulseViewProps['onOpenChannels']
}

/** 头版专题内嵌的跨平台扩散路径时间线 + 可展开单源排名微折线（纯 CSS/SVG）。 */
export function TopicSpreadTimeline({ cluster, calmMode, onOpenChannels, revision }: TopicSpreadTimelineProps) {
  const { t } = useI18n()
  const [expandedTopic, setExpandedTopic] = useState<string>()
  const showAll = expandedTopic === cluster.id
  const topicId = cluster.id
  const requestKey = `${topicId}:${revision ?? 0}`
  const [timelineState, setTimelineState] = useState<{ key: string; timeline: TopicTimelineResult | null }>({
    key: requestKey,
    timeline: null,
  })
  const [expandedState, setExpandedState] = useState<{ key: string; id: string | null }>({ key: requestKey, id: null })
  const timeline = timelineState.key === requestKey ? timelineState.timeline : null
  const expandedPlatform = expandedState.key === requestKey ? expandedState.id : null
  const setExpandedPlatform = (id: string | null) => setExpandedState({ key: requestKey, id })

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

  const nodes = spreadNodes(cluster.sources, timeline?.hops ?? [])
  const active = nodes.find(node => node.platformKey === expandedPlatform)
  const series = active && timeline?.rankSeriesBySourceId[active.sourceId]
  const lag = timeline?.crossRegionLag
  const multiple = nodes.length > 1
  return (
    <section id="topic-spread-timeline" aria-label={t('pulse.crossPlatformDiffusionPath')}
      className="gn-topic-spread gn-meta" data-multiple={multiple} data-observed={Boolean(timeline?.hops.length)}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="gn-ui font-semibold text-[var(--ink)]">{t('r40.spread')}</h2>
        {multiple && <div className="gn-spread-brief">
          <span className="flex gap-1" aria-hidden>{nodes.slice(0, 5).map(node =>
            <SourceMark key={node.platformKey} size="sm" platform={node.platform} label={node.label} />)}</span>
          <EditorialButton variant="link" className="min-h-6" aria-expanded={showAll} onClick={() => {
            setExpandedTopic(showAll ? undefined : topicId)
            setExpandedPlatform(null)
          }}>{showAll ? t('r40.collapse') : t('r42.spread.expand', { n: nodes.length })}</EditorialButton>
        </div>}
        {!calmMode && (
          <div className="gn-spread-heat">
            <span className="tabular-nums"><strong className="gn-lead text-[var(--ink)]">{cluster.heatIndex}</strong>/100</span>
            {cluster.sparkline24h.length > 0 && (
              <RankSparklinePopover className="gn-topic-trend" points={cluster.sparkline24h.map(heat => ({ heat }))} />
            )}
            <span className="sr-only">{t('pulse.heatLabel')}</span>
          </div>
        )}
      </div>
      <ol data-expanded={showAll || !multiple} aria-label={nodes.length + ' ' + t('pulse.platformNodes')}>
        {nodes.map((node, index) => (
          <SpreadNodeItem key={node.platformKey} node={node} first={index === 0 && node.offsetMinutes !== undefined}
            calmMode={calmMode} open={node.platformKey === active?.platformKey}
            onToggle={() => setExpandedPlatform(active?.platformKey === node.platformKey ? null : node.platformKey)} />
        ))}
      </ol>
      {active && (
        <div className="gn-spread-detail">
          {series?.length ? <SourceRankSparkline points={series} /> : <span className="min-w-0 truncate">{active.title}</span>}
          <EditorialButton onClick={() => onOpenChannels(active.platform, active.url, active.sourceLabel)}>
            {t('pulse.viewChannel')}
          </EditorialButton>
        </div>
      )}
      {lag && <SpreadLag lag={lag} />}
    </section>
  )
}

function SpreadNodeItem({ node, first, calmMode, open, onToggle }: {
  node: ReturnType<typeof spreadNodes>[number]
  first: boolean
  calmMode?: boolean
  open: boolean
  onToggle: () => void
}) {
  const { t } = useI18n()
  const later = node.offsetMinutes != null && node.offsetMinutes > 0
  return (
    <li>
      <EditorialButton variant="plain" title={[node.label, node.title, first && t('pulse.starterHint')].filter(Boolean).join(' · ')}
        aria-expanded={open} onClick={onToggle}>
        <span className="text-[var(--gn-accent-2)]">
          {first ? t('r40.first') : later ? t('r40.minutes', { n: node.offsetMinutes! }) : null}
        </span>
        <SourceMark platform={node.platform} label={node.label} />
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate font-semibold text-[var(--ink)]">{node.label}</span>
          {!calmMode && node.bestRank != null && node.bestRank > 0 && <span className="tabular-nums">#{node.bestRank}</span>}
        </span>
      </EditorialButton>
    </li>
  )
}

function SpreadLag({ lag }: { lag: NonNullable<TopicTimelineResult['crossRegionLag']> }) {
  const { t } = useI18n()
  const place = (region: typeof lag.fromRegion) => t(region === 'cn' ? 'pulse.domesticPlatform' : 'pulse.overseasPlatform')
  return (
    <p className="basis-full">{t('pulse.theFirstTransmissionTimeDifference')}{place(lag.fromRegion)}{t('pulse.appearFirst')}{place(lag.toRegion)}{t('pulse.relayOffset')}{' '}{lag.lagMinutes}{' '}{t('pulse.minute')}</p>
  )
}
