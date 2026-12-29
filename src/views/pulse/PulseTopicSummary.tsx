import { PulseTopicMasthead } from './PulseTopicMasthead'
import { useLayoutEffect } from 'react'
import { topicSummary } from './topic-summary'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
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
  const readSource = (source: SourceItem) => {
    readState?.markClusterRead(leadCluster)
    readState?.markSourceRead(source)
    if (unreadOnly) setPinnedReadId(leadCluster.id)
    setReadingSource({ clusterId: leadCluster.id, source })
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={detailScrollRef} className="min-h-0 flex-1 overflow-y-auto pb-5">
        <div key={leadCluster.id} className="gn-topic-summary animate-content-fade">
          <PulseTopicMasthead {...{ model, leadCluster, readSource, distinctSummary }} />
          <div className="gn-topic-columns">
            <TopicSpreadTimeline cluster={leadCluster} revision={revision} calmMode={settings.reading.calmMode}
              onOpenChannels={onOpenChannels} />
            <div className="min-w-0">
              {watched && leadUnread > 0 && (
                <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}
                  className="gn-meta mt-3 text-left text-[var(--accent)] hover:underline">{t('pulse.newFromLastSnapshot')}{' '}{leadUnread}{' '}{t('pulse.articleUpdatesView')}</button>
              )}
              {hasBilingual && (
                <div className="mt-3">
                  <TemperatureSpectrumBar cluster={leadCluster} variant="compact" onOpenContrast={() => onContrast(leadCluster.id)} />
                </div>
              )}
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
        </div>
      </div>
      <ScrollToTopButton scrollRef={detailScrollRef} resetKey={leadCluster.id} />
    </div>
  )
}
