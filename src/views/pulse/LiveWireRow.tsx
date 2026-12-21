import { memo } from 'react'
import { Check, Circle, ExternalLink, Eye, EyeOff, Filter } from 'lucide-react'
import { ListTitleText } from '@/components/common/BilingualText'
import { EditorialCurationTrigger } from '@/components/common/EditorialCurationTrigger'
import { buildEditorialCurationTarget } from '@/lib/editorial-curation-subject'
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
  cluster, index, settings, active, keyboardCursor, tracking, unread, onToggleWatch, onSelectCluster,
  onOpenInNewTab, onHideTopic, read = false, onToggleRead,
}: {
  cluster: TopicCluster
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
      curation: buildEditorialCurationTarget(editorial?.curation, cluster.headline, cluster.sources, cluster.id),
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
    }
  }
  const mixed = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const metadata = formatWireMetadata(cluster, index, tracking, unread, t)
  const hasCuration = Boolean(editorial?.curation)
  const padding = rowActionPadding(hasCuration, Boolean(onToggleRead))

  return (
    <article data-updated-at={cluster.updatedAt} data-source-count={cluster.sources.length}
      data-region={mixed ? 'mixed' : cluster.sources[0]?.region}
      data-read={read ? 'true' : undefined}
      className="group relative">
      <LiveWireTopicButton cluster={cluster} settings={settings} active={active} keyboardCursor={keyboardCursor}
        onSelectCluster={onSelectCluster} onOpenInNewTab={onOpenInNewTab} read={read} padding={padding}
        metadata={metadata} getEditorialSubject={getEditorialSubject} />
      <LiveWireRowActions cluster={cluster} watching={watching} read={read} hasCuration={hasCuration}
        onToggleWatch={onToggleWatch} onToggleRead={onToggleRead} onOpenInNewTab={onOpenInNewTab}
        onHideTopic={onHideTopic} getEditorialSubject={getEditorialSubject} />
    </article>
  )
})

function rowActionPadding(hasCuration: boolean, canToggleRead: boolean) {
  if (hasCuration) return 'pr-40'
  return canToggleRead ? 'pr-24' : 'pr-16'
}

function formatWireMetadata(
  cluster: TopicCluster, index: number, tracking: TopicTracking | undefined, unread: number,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const unverifiedRumor = isWireUnverifiedRumor(cluster)
  const streak = Math.max(1, ...cluster.sources.map((source) => source.consecutiveRuns ?? 1))
  const maxRankDelta = cluster.maxRankDelta ?? Math.max(0, ...cluster.sources.map((source) => source.rankDelta ?? 0))
  const isNew = (cluster.lifecycleBadges ?? []).includes('new')
  return [
    String(index + 1).padStart(2, '0'),
    unverifiedRumor && t('r18.rumor.wireBadge'),
    isNew && t('r29.pulse.newListing'),
    maxRankDelta > 0 && '↑' + maxRankDelta,
    streak >= 2 && t('pulse.continuousList') + streak + t('pulse.wheel'),
    cluster.sources[0] && displaySourceName(cluster.sources[0]),
    formatRelativeTimeZh(cluster.updatedAt),
    cluster.sources.length > 1 && cluster.sources.length + t('pulse.source'),
    tracking?.pinned && t('pulse.focus'),
    cluster.boosted && t('pulse.care'),
    unread > 0 && unread + t('pulse.updates'),
  ].filter(Boolean).join(' · ')
}

function LiveWireTopicButton({
  cluster, settings, active, keyboardCursor, onSelectCluster, onOpenInNewTab, read, padding, metadata, getEditorialSubject,
}: {
  cluster: TopicCluster
  settings: SettingsV1
  active: boolean
  keyboardCursor?: boolean
  onSelectCluster: (id: string) => void
  onOpenInNewTab?: (id: string) => void
  read: boolean
  padding: string
  metadata: string
  getEditorialSubject: () => EditorialSubject
}) {
  return (
    <button type="button" aria-current={active ? 'true' : undefined}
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
      className={cn('gn-feed-row', padding,
        read && 'gn-feed-row-read', keyboardCursor && 'outline outline-1 -outline-offset-1 outline-[var(--accent)]')}>
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className={cn('gn-meta mt-1 block truncate text-[var(--ink-subtle)]', read && 'opacity-75')} title={metadata}>{metadata}</span>
    </button>
  )
}

function LiveWireReadToggle({ cluster, read, onToggleRead }: {
  cluster: TopicCluster; read: boolean; onToggleRead: (cluster: TopicCluster) => void
}) {
  const { t } = useI18n()
  return (
      <button type="button" aria-pressed={read}
        title={read ? t('channels.markAsUnread') : t('modals.markAsRead')}
        aria-label={(read ? t('channels.markAsUnread2') : t('channels.markAsRead')) + cluster.headline}
        className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
        onClick={() => onToggleRead(cluster)}>
        {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
      </button>
  )
}

function LiveWireRowActions({
  cluster, watching, read, hasCuration, onToggleWatch, onOpenInNewTab, onToggleRead, onHideTopic, getEditorialSubject,
}: {
  cluster: TopicCluster
  watching: boolean
  read: boolean
  hasCuration: boolean
  onToggleWatch: (id: string) => void
  onOpenInNewTab?: (id: string) => void
  onToggleRead?: (cluster: TopicCluster) => void
  onHideTopic?: (id: string) => void
  getEditorialSubject: () => EditorialSubject
}) {
  const { t } = useI18n()
  return (
    <div className="absolute top-2 right-2 flex items-center gap-0.5">
      {onOpenInNewTab && (
        <button type="button"
          title={t('r20.tabs.openNew')}
          aria-label={`${t('r20.tabs.openNew')} ${cluster.headline}`}
          className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
          onClick={() => onOpenInNewTab(cluster.id)}>
          <ExternalLink size={13} aria-hidden />
        </button>
      )}
      {onToggleRead && <LiveWireReadToggle cluster={cluster} read={read} onToggleRead={onToggleRead} />}
      <button type="button" aria-pressed={watching}
        aria-label={(watching ? t('pulse.pauseAttention') : t('pulse.focusOn')) + cluster.headline}
        className={cn('gn-icon-btn gn-row-action size-7',
          watching && 'opacity-100 text-[var(--accent)]')}
        onClick={() => onToggleWatch(cluster.id)}>
        {watching ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
      </button>
      {hasCuration && <EditorialCurationTrigger subject={getEditorialSubject} />}
      {onHideTopic && (
        <button type="button"
          title={t('r18.rumor.hideTopic')}
          aria-label={t('r18.rumor.hideTopic') + cluster.headline}
          className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
          onClick={() => onHideTopic(cluster.id)}>
          <Filter size={13} aria-hidden />
        </button>
      )}
    </div>
  )
}
