import { SourceMark } from '@/components/common/SourceMark'
import { ListRow } from '@/components/common/ListRow'
import { memo } from 'react'
import { ListTitleText } from '@/components/common/BilingualText'
import { ListRowActions } from '@/components/common/ListRowActions'
import { buildEditorialCurationTarget, withInterestChoices } from '@/lib/editorial-curation-subject'
import { editorialTriggerProps, type EditorialSubject } from '@/lib/editorial-context-menu'
import { useEditorialWorkspace } from '@/lib/editorial-workspace'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { formatRelativeTimeZh, displaySourceName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { isWireUnverifiedRumor } from './pulse-wire-visibility'

export const LiveWireRow = memo(function LiveWireRow({
  cluster, index, showNew = true, settings, active, keyboardCursor, tracking, unread, onToggleWatch, onSelectCluster,
  onOpenInNewTab, onHideTopic, onExplainTopic, read = false, onToggleRead,
}: {
  cluster: TopicCluster
  showNew?: boolean
  index: number
  settings: SettingsV1
  active: boolean
  keyboardCursor?: boolean
  tracking?: TopicTracking
  unread: number
  onToggleWatch: (id: string) => void
  onSelectCluster: (id: string) => void
  onOpenInNewTab?: (id: string) => void
  onHideTopic?: (id: string) => void
  onExplainTopic?: (id: string) => void
  read?: boolean
  onToggleRead?: (cluster: TopicCluster) => void
}) {
  const { t } = useI18n()
  const watching = tracking?.status === 'watching'
  const editorial = useEditorialWorkspace()
  const getEditorialSubject = (): EditorialSubject => {
    const lead = cluster.sources[0]
    return {
      title: cluster.headline,
      url: lead?.url,
      curation: withInterestChoices(buildEditorialCurationTarget(editorial?.curation, cluster.headline, cluster.sources, cluster.id), cluster),
      openTab: lead && onOpenInNewTab ? () => onOpenInNewTab(cluster.id) : undefined,
      read: onToggleRead ? { value: read, set: () => onToggleRead(cluster) } : undefined,
      follow: { value: watching, set: () => onToggleWatch(cluster.id) },
      bookmark: lead && editorial ? {
        value: editorial.savedUrls.has(lead.url),
        set: () => editorial.toggleSave(lead, cluster.id),
      } : undefined,
      dossier: {
        itemKind: 'topic', entityId: cluster.id, title: cluster.headline, url: lead?.url, excerpt: cluster.neutralSummary,
      },
      extraGroups: [{
        id: 'list', items: [
          ...(onExplainTopic ? [{ id: 'why-here', label: 'r35.why.title' as const, run: () => onExplainTopic(cluster.id) }] : []),
          ...(onHideTopic ? [{ id: 'hide-topic', label: 'r18.rumor.hideTopic' as const, run: () => onHideTopic(cluster.id) }] : []),
        ],
      }],
    }
  }
  const mixed = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const metadata = formatWireMetadata(cluster, showNew, tracking, unread, t, settings.reading.calmMode)

  return (
    <article data-updated-at={cluster.updatedAt} data-source-count={cluster.sources.length}
      data-region={mixed ? 'mixed' : cluster.sources[0]?.region}
      data-read={read ? 'true' : undefined}
      className="group relative">
      <LiveWireTopicButton index={index} cluster={cluster} settings={settings} active={active} keyboardCursor={keyboardCursor}
        onSelectCluster={onSelectCluster} onOpenInNewTab={onOpenInNewTab} read={read}
        metadata={metadata} getEditorialSubject={getEditorialSubject} />
      <ListRowActions title={cluster.headline} read={read} getEditorialSubject={getEditorialSubject}
        onToggleRead={onToggleRead && (() => onToggleRead(cluster))} />
    </article>
  )
})

function formatWireMetadata(
  cluster: TopicCluster, showNew: boolean, tracking: TopicTracking | undefined, unread: number,
  t: ReturnType<typeof useI18n>['t'], calmMode = false,
): string {
  const unverifiedRumor = isWireUnverifiedRumor(cluster)
  const streak = Math.max(1, ...cluster.sources.map((source) => source.consecutiveRuns ?? 1))
  const maxRankDelta = cluster.maxRankDelta ?? Math.max(0, ...cluster.sources.map((source) => source.rankDelta ?? 0))
  const isNew = (cluster.lifecycleBadges ?? []).includes('new')
  return [
    cluster.sources[0] && displaySourceName(cluster.sources[0]),
    formatRelativeTimeZh(cluster.updatedAt),
    unverifiedRumor && t('r18.rumor.wireBadge'),
    showNew && isNew && t('r29.pulse.newListing'),
    !calmMode && maxRankDelta > 0 && '↑' + maxRankDelta,
    !calmMode && streak >= 2 && t('pulse.continuousList') + streak + t('pulse.wheel'),
    tracking?.status === 'watching' && t('r31.pulse.followed'),
    tracking?.pinned && t('pulse.focus'),
    cluster.boosted && t('pulse.care'),
    !calmMode && unread > 0 && unread + t('pulse.updates'),
  ].filter(Boolean).join(' · ')
}

function LiveWireTopicButton({
  index, cluster, settings, active, keyboardCursor, onSelectCluster, onOpenInNewTab, read, metadata, getEditorialSubject,
}: {
  cluster: TopicCluster
  settings: SettingsV1
  active: boolean
  keyboardCursor?: boolean
  onSelectCluster: (id: string) => void
  onOpenInNewTab?: (id: string) => void
  read: boolean
  index: number
  metadata: string
  getEditorialSubject: () => EditorialSubject
}) {
  const { t } = useI18n()
  const calm = settings.reading.calmMode
  const rank = calm ? '' : String(index + 1).padStart(2, '0')
  const platform = cluster.sources[0]?.platform
  return (
    <ListRow type="button" aria-current={active ? 'true' : undefined}
      data-pulse-key-row={cluster.id} data-pulse-key-cursor={keyboardCursor ? 'true' : undefined}
      {...editorialTriggerProps('hotspot', getEditorialSubject)}
      onClick={(event) => {
        if (onOpenInNewTab && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          onOpenInNewTab(cluster.id)
          return
        }
        onSelectCluster(cluster.id)
      }}
      onAuxClick={(event) => {
        if (event.button === 1 && onOpenInNewTab) {
          event.preventDefault()
          onOpenInNewTab(cluster.id)
        }
      }}
      className={cn(
        read && 'gn-feed-row-read', keyboardCursor && 'outline outline-1 -outline-offset-1 outline-[var(--accent)]')}>
      <span className="min-w-0 flex-1">
        <ListTitleText text={cluster.headline} settings={settings} className="gn-wire-title" />
        <span className="gn-meta mt-1 flex items-center gap-1.5 text-[var(--ink-subtle)]" title={[rank, metadata, cluster.sources.length + t('pulse.source')].filter(Boolean).join(' · ')}>
          {platform && <SourceMark platform={platform} label={cluster.sources[0]?.sourceLabel} size="sm" />}
          <span className="truncate">{metadata}</span>
          {active && !calm && <WireTrend values={cluster.sparkline24h} />}
          <span className="ml-auto shrink-0 tabular-nums">{cluster.sources.length}{t('pulse.source')}</span>
        </span>
      </span>
      {/* Keep the headline first in the accessible name while the rank leads visually. */}
      {!calm && <span className="gn-meta order-first mt-0.5 w-6 shrink-0 text-[var(--ink-subtle)] tabular-nums">{rank}</span>}
      {read && <span className="sr-only">{t('modals.read')}</span>}
    </ListRow>
  )
}

function WireTrend({ values }: { values: number[] }) {
  const series = values.filter(Number.isFinite).slice(-24)
  if (series.length < 2) return null
  const low = Math.min(...series)
  const span = Math.max(1, Math.max(...series) - low)
  const points = series.map((value, i) => [i * 32 / (series.length - 1), 11 - (value - low) * 10 / span].join(','))
  return (
    <svg width="34" height="12" viewBox="-1 0 34 12" className="shrink-0 max-[1279px]:group-hover:invisible max-[1279px]:group-focus-within:invisible" aria-hidden>
      <polyline points={points.join(' ')} fill="none" stroke="var(--accent)" strokeWidth="1.4" />
    </svg>
  )
}
