import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { useLayoutEffect } from 'react'
import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { BilingualText } from '@/components/common/BilingualText'
import { Eye, Newspaper } from 'lucide-react'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { quotedLead, topicSummary } from './topic-summary'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { resolveClusterAiTags } from '@/lib/workspace-filters'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <div className="gn-meta truncate text-[var(--ink-muted)] tabular-nums">
        {getClusterCategoryTheme(leadCluster).label} · {t('pulse.reportCount', { count: leadCluster.sources.length })} · {formatRelativeTimeZh(leadCluster.updatedAt)}{t('github.renew')}{resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
      </div>
      <CoverageBlindspotStrip key={leadCluster.id} topicId={leadCluster.id} variant="badge" />
      <div className="ml-auto flex flex-wrap items-center gap-1">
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
  const distinctSummary = topicSummary(leadCluster.headline, leadCluster.neutralSummary)
  const quote = !distinctSummary && quotedLead(leadCluster.headline, leadCluster.sources)
  const readSource = (source: SourceItem) => {
    readState?.markClusterRead(leadCluster)
    readState?.markSourceRead(source)
    if (unreadOnly) setPinnedReadId(leadCluster.id)
    setReadingSource({ clusterId: leadCluster.id, source })
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={detailScrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5 lg:px-10">
        <div key={leadCluster.id} className="gn-topic-summary animate-content-fade mx-auto max-w-[760px]">
        <PulseTopicHeader model={model} leadCluster={leadCluster} />
        <h1 className="font-editorial gn-headline mt-2 text-balance font-semibold tracking-[-0.025em] text-[var(--ink)]">
          <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
        </h1>
        {distinctSummary && <p className="gn-ui mt-3 leading-relaxed text-[var(--ink-muted)]">
          <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
        </p>}
        {quote && (
          <blockquote className="gn-ui mt-3 leading-relaxed text-[var(--ink-muted)]" data-quoted-source={quote.id}>
            {quote.excerpt}{' '}
            <EditorialButton variant="link" className="gn-meta" onClick={() => readSource(quote)}>
              {t('pulse.quotedFrom', { source: displaySourceName(quote) })}
            </EditorialButton>
          </blockquote>
        )}
        {watched && leadUnread > 0 && (
          <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}
            className="gn-meta mt-3 text-left text-[var(--accent)] hover:underline">{t('pulse.newFromLastSnapshot')}{' '}{leadUnread}{' '}{t('pulse.articleUpdatesView')}</button>
        )}
        {hasBilingual && (
          <div className="mt-3">
            <TemperatureSpectrumBar cluster={leadCluster} variant="compact" onOpenContrast={() => onContrast(leadCluster.id)} />
          </div>
        )}
        <TopicSpreadTimeline cluster={leadCluster} revision={revision} calmMode={settings.reading.calmMode}
          onOpenChannels={onOpenChannels} />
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
          onReadSource={readSource}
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
