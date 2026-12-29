import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { useLayoutEffect } from 'react'
import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { BilingualText } from '@/components/common/BilingualText'
import { Eye, Newspaper } from 'lucide-react'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { resolveClusterAiTags } from '@/lib/workspace-filters'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'
import type { TopicCluster } from '@/contracts/glassnews'
import { OpticalPerspectiveLens } from './OpticalPerspectiveLens'
import { TopicSpreadTimeline } from './TopicSpreadTimeline'
import { ContextRecallStrip } from '@/components/recall/ContextRecallStrip'
import { topicScroll } from './pulse-session'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

interface PulseTopicProps {
  model: PulseWorkspaceModel
  leadCluster: TopicCluster
}

export function PulseTrackingActions({ model, leadCluster }: PulseTopicProps) {
  const { trackings, onTogglePin, onSaveSnapshot, onSetTrackingStatus, onOpenChangeLog, t } = model
  const tracking = trackings[leadCluster.id]
  const leadStatus = tracking?.status ?? 'untracked'
  const leadPinned = Boolean(tracking?.pinned)
  return (
    <>
      <MenuItem onClick={() => onTogglePin(leadCluster.id)}>{leadPinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}</MenuItem>
      <MenuItem onClick={() => onSaveSnapshot(leadCluster.id)}>{t('pulse.saveSnapshot')}</MenuItem>
      {leadStatus === 'paused' || leadStatus === 'closed' || leadStatus === 'resolved' ? (
        <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'watching')}>{t('pulse.restoreAttention')}</MenuItem>
      ) : [1, 3, 7].map((days) => (
        <MenuItem key={days} onClick={() => onSetTrackingStatus(leadCluster.id, 'paused', { pauseDays: days })}>{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</MenuItem>
      ))}
      {leadStatus !== 'resolved' && <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'resolved')}>{t('pulse.flagProcessed')}</MenuItem>}
      {leadStatus !== 'closed' && <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'closed')}>{t('pulse.turnOffHotspot')}</MenuItem>}
      <MenuItem onClick={() => onOpenChangeLog(leadCluster.id)}>{t('pulse.viewChangeHistory')}</MenuItem>
    </>
  )
}

function PulseTopicHeader({ model, leadCluster }: PulseTopicProps) {
  const { onOpenBriefing, unreadAlertCount, trackings, onSetTrackingStatus, t } = model
  const watching = trackings[leadCluster.id]?.status === 'watching'
  const toggleWatch = () => onSetTrackingStatus(leadCluster.id, watching ? 'untracked' : 'watching')
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
      <CoverageBlindspotStrip key={leadCluster.id} topicId={leadCluster.id} variant="badge" />
      <div className="gn-meta truncate text-[var(--ink-muted)] tabular-nums">
        {getClusterCategoryTheme(leadCluster).label} · {leadCluster.sources.length}{' '}{t('pulse.articleSource')}{' '}{formatRelativeTimeZh(leadCluster.updatedAt)}{t('github.renew')}{resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onOpenBriefing && (
          <EditorialButton
            variant="ghost"
            size="sm"
            icon={<Newspaper size={14} />}
            onClick={onOpenBriefing}
          >{t('modals.todaySQuickFacts2')}{unreadAlertCount > 0 ? ` (${unreadAlertCount})` : ''}
          </EditorialButton>
        )}
        <AddToDossierButton
          itemKind="topic"
          entityId={leadCluster.id}
          title={leadCluster.headline}
          excerpt={leadCluster.neutralSummary}
          compact
        />
        <EditorialButton variant="ghost" size="sm" icon={<Eye size={14} />}
          aria-pressed={watching} onClick={toggleWatch}>
          {watching ? t('pulse.following') : t('pulse.focusOn2')}
        </EditorialButton>
        <MoreActions label={t('pulse.moreHotSpots')}><PulseTrackingActions model={model} leadCluster={leadCluster} /></MoreActions>
      </div>
    </div>
  )
}

export function PulseTopicSummary({ model, leadCluster }: PulseTopicProps) {
  const {
    defaultLens, settings, credentials, savedUrls, trackings, unreadCountByTopic, revision,
    onOpenChangeLog, onContrast, onDebate, onOpenChannels, onToggleSaveArticle,
    onOpenTranslationSettings, onToast, readState, unreadOnly, setPinnedReadId, setReadingSource,
    detailScrollRef, t,
  } = model
  useLayoutEffect(() => {
    if (detailScrollRef.current) detailScrollRef.current.scrollTop = topicScroll.current
  }, [detailScrollRef, leadCluster.id])
  const tracking = trackings[leadCluster.id]
  const watched = tracking?.status === 'watching' || Boolean(tracking?.pinned)
  const leadUnread = unreadCountByTopic[leadCluster.id] ?? 0
  const hasBilingual = leadCluster.cnStances.length > 0 && leadCluster.enStances.length > 0
  const leadPlatforms = Array.from(new Map(leadCluster.sources.map((source) => [displaySourceName(source), source])).values())
  const distinctSummary = resolveDistinctSummary(leadCluster.headline, leadCluster.neutralSummary)
  const ranks = leadCluster.sources.flatMap(({ sourceRank }) => sourceRank && sourceRank > 0 ? [sourceRank] : [])
  const bestRank = ranks.length ? Math.min(...ranks) : null
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={detailScrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
        <div key={leadCluster.id} className="animate-content-fade mx-auto max-w-[760px]">
        <PulseTopicHeader model={model} leadCluster={leadCluster} />
        <h1 className="font-editorial gn-headline mt-5 font-semibold tracking-[-0.025em] text-[var(--ink)]">
          <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
        </h1>
        {distinctSummary && <p className="gn-lead mt-3 text-[var(--ink-muted)]">
          <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
        </p>}
        {watched && leadUnread > 0 && (
          <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}
            className="gn-meta mt-3 text-left text-[var(--accent)] hover:underline">{t('pulse.newFromLastSnapshot')}{' '}{leadUnread}{' '}{t('pulse.articleUpdatesView')}</button>
        )}
        <div className="mt-4 border-y border-[var(--rule)] py-2">
          {hasBilingual ? (
            <TemperatureSpectrumBar cluster={leadCluster} variant="compact" onOpenContrast={() => onContrast(leadCluster.id)} />
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <span className="gn-meta shrink-0 text-[var(--ink-muted)] tabular-nums">{t('r29.heat.topic', { score: leadCluster.heatIndex })}{bestRank !== null && t('pulse.highest') + bestRank}
              </span>
              <div className="gn-no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
                {leadPlatforms.map((source) => (
                  <button key={displaySourceName(source)} type="button" title={t('pulse.viewChannel')}
                    onClick={() => onOpenChannels(source.platform, source.url, source.sourceLabel)}
                    className="shrink-0 cursor-pointer hover:opacity-75">
                    <PlatformBadge platform={source.platform} label={displaySourceName(source)} size="sm" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <TopicSpreadTimeline topicId={leadCluster.id} revision={revision} />
        <ContextRecallStrip
          topicId={leadCluster.id}
          headline={leadCluster.headline}
          summary={distinctSummary ?? undefined}
        />
        <OpticalPerspectiveLens
          cluster={leadCluster}
          defaultLens={defaultLens}
          settings={settings}
          credentials={credentials}
          savedUrls={savedUrls}
          onReadSource={(source) => {
            readState?.markClusterRead(leadCluster)
            readState?.markSourceRead(source)
            if (unreadOnly) setPinnedReadId(leadCluster.id)
            setReadingSource({ clusterId: leadCluster.id, source })
          }}
          onToggleSaveSource={(source) => onToggleSaveArticle(source, leadCluster.id)}
          onOpenTranslationSettings={onOpenTranslationSettings}
          onToast={onToast}
          onDebate={() => onDebate(leadCluster.id)}
        />
        <ExternalCommentsPanel scope="topic" topicId={leadCluster.id} headline={leadCluster.headline} onToast={onToast} />
      </div>
    </div>
    <ScrollToTopButton scrollRef={detailScrollRef} resetKey={leadCluster.id} />
    </div>
  )
}
