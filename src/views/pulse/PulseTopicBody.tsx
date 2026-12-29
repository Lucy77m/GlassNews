import { RankSparklinePopover } from '@/components/pulse/RankSparklinePopover'
import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { MenuItem } from '@/components/common/MoreActions'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { DifferenceEvidence } from './DifferenceEvidence'
import { PulseTrackingActions } from './PulseTopicMasthead'
import { PulseTopicSummary } from './PulseTopicSummary'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

type PulseTopicBodyProps = PulseWorkspaceParts & { leadCluster: TopicCluster }

export function PulseTopicBody({ model, rail, leadCluster }: PulseTopicBodyProps) {
  const { frontMode, frontPageBridge, differenceTarget, readingSource, t } = model
  if (frontMode === 'overview' && frontPageBridge) return null
  if (frontMode === 'list') {
    return <p className="gn-caption px-6 py-4 text-[var(--ink-muted)]">{t('r30.reading.pickHotspot')}</p>
  }
  if (frontMode === 'difference' && differenceTarget) {
    return <PulseDifference model={model} target={differenceTarget} />
  }
  const article = leadCluster.sources.length === 1 ? leadCluster.sources[0]
    : readingSource?.clusterId === leadCluster.id
      ? leadCluster.sources.find(({ id }) => id === readingSource.source.id) ?? null : null
  return article
    ? <PulseArticleReader model={model} rail={rail} leadCluster={leadCluster} article={article} />
    : <PulseTopicSummary model={model} leadCluster={leadCluster} />
}

function PulseDifference({ model, target: differenceTarget }: {
  model: PulseWorkspaceParts['model']
  target: NonNullable<PulseWorkspaceParts['model']['differenceTarget']>
}) {
  const { settings, savedUrls, onToggleSaveArticle, webViewSuppressed, setFrontPageTick } = model
  return (
    <DifferenceEvidence
      key={differenceTarget.difference.id}
      settings={settings}
      topicId={differenceTarget.topicId}
      differenceId={differenceTarget.difference.id}
      fallback={differenceTarget.difference}
      savedUrls={savedUrls}
      onToggleSave={onToggleSaveArticle}
      webViewSuppressed={webViewSuppressed}
      onChanged={() => setFrontPageTick((value) => value + 1)}
    />
  )
}

function PulseArticleReader({ model, rail, leadCluster, article }: PulseTopicBodyProps & { article: SourceItem }) {
  const {
    settings, webViewSuppressed, setReadingSource, t, savedUrls, onToggleSaveArticle, onDebate,
    onOpenTranslationSettings, onToast, trackings, onSetTrackingStatus, onOpenChannels, readerResume,
  } = model
  const { exitKeyboardReading } = rail
  const watching = trackings[leadCluster.id]?.status === 'watching'
  const toggleWatch = () => onSetTrackingStatus(leadCluster.id, watching ? 'untracked' : 'watching')
  return (
    <ReaderTabDeck
      coverage={<>
        <CoverageBlindspotStrip key={leadCluster.id} topicId={leadCluster.id} variant="badge" />
        {!settings.reading.calmMode && leadCluster.sparkline24h.length > 0 && (
          <RankSparklinePopover className="gn-topic-trend" points={leadCluster.sparkline24h.map(heat => ({ heat }))} />
        )}
      </>}
      topicMetrics={{ heatIndex: leadCluster.heatIndex, sourceUrls: leadCluster.sources.map((item) => item.url) }}
      source={article}
      startInPureMode={leadCluster.sources.length === 1}
      resumeIntent={readerResume ?? undefined}
      settings={settings}
      webViewSuppressed={webViewSuppressed}
      onBack={leadCluster.sources.length > 1 ? () => setReadingSource(null) : undefined}
      onKeyboardExit={exitKeyboardReading}
      backLabel={t('pulse.returnToHotTopics')}
      isSaved={savedUrls.has(article.url)}
      savedUrls={savedUrls}
      onToggleSave={(source) => onToggleSaveArticle(source, leadCluster.id)}
      onOpenAiDesk={() => onDebate(leadCluster.id)}
      onOpenTranslationSettings={onOpenTranslationSettings}
      onToast={onToast}
      extraActions={leadCluster.sources.length === 1 ? (
        <>
          <MenuItem onClick={toggleWatch}>{watching ? t('pulse.unfollow') : t('pulse.payAttentionToHotSpots')}</MenuItem>
          <PulseTrackingActions model={model} leadCluster={leadCluster} />
          <MenuItem onClick={() => onOpenChannels(article.platform, article.url, article.sourceLabel)}>{t('pulse.goToChannelBrowsing')}</MenuItem>
        </>
      ) : undefined}
    />
  )
}
