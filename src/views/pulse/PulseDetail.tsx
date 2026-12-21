import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { displaySourceName } from '@/lib/format'
import { BilingualText } from '@/components/common/BilingualText'
import { Eye, Newspaper } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { formatRelativeTimeZh } from '@/lib/format'
import { resolveClusterAiTags } from '@/lib/workspace-filters'
import { LiveWireRail } from './LiveWireRail'
import { OpticalPerspectiveLens } from './OpticalPerspectiveLens'
import { TopicSpreadTimeline } from './TopicSpreadTimeline'
import { FrontPageOverview } from './FrontPageOverview'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { DifferenceEvidence } from './DifferenceEvidence'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'

import type { usePulseNavigation } from './usePulseNavigation'
import type { usePulseRail } from './usePulseRail'
import type { ReactNode } from 'react'
import { useMemo } from 'react'

export function PulseDetail({ model, rail, subfilters }: {
  model: ReturnType<typeof usePulseNavigation>
  rail: ReturnType<typeof usePulseRail>
  subfilters: ReactNode
}) {
  const {
    defaultLens,
    domainFilter,
    clusters,
    rightRailCollapsed,
    webViewSuppressed,
    settings,
    credentials,
    trackings,
    unreadCountByTopic,
    savedUrls,
    syncing,
    revision,
    mutedCount,
    onSetTrackingStatus,
    onTogglePin,
    onSaveSnapshot,
    onToggleSaveArticle,
    onOpenChangeLog,
    onContrast,
    onDebate,
    onOpenChannels,
    onOpenSourcesSettings,
    onOpenTranslationSettings,
    onToast,
    onOpenBriefing,
    unreadAlertCount,
    readState,
    hasMoreClusters,
    onLoadMoreClusters,
    t,
    sortMode,
    setSortMode,
    regionFilter,
    setRegionFilter,
    unreadOnly,
    setUnreadOnly,
    lifecycleFilter,
    setLifecycleFilter,
    setPinnedReadId,
    showRegions,
    readingSource,
    setReadingSource,
    frontPageBridge,
    frontMode,
    differenceTarget,
    frontPageTick,
    setFrontPageTick,
    overviewScrollRef,
    detailScrollRef,
    backToOverview,
    handleOpenTopicFromFrontPage,
    handleOpenDifference,
  } = model
  const {
    category,
    railClusters,
    isClusterRead,
    unreadClusterCount,
    visibleRailClusters,
    keyboardCursorId,
    exitKeyboardReading,
    handleExplicitSelectCluster,
    openClusterInNewTab,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    handleToggleClusterRead,
    toggleRailWatch,
    visibleCluster,
    viewToggle,
    subfilter,
    selectSubfilter,
    includeBroadAi,
    toggleIncludeBroadAi,
    canSortByGap,
  } = rail
  const customScope = useMemo(() => domainFilter.startsWith('custom:')
    ? { key: domainFilter as `custom:${string}`, topicIds: clusters.map(item => item.id) }
    : undefined, [domainFilter, clusters])
  const readTopicIds = useMemo(() => {
    if (!readState) return undefined
    const ids: string[] = []
    for (const key of readState.readKeys) {
      if (key.startsWith('topic:')) ids.push(key.slice('topic:'.length))
    }
    return ids
  }, [readState])
  if (!visibleCluster) return null
  const handleClearFrontFilters = () => {
    setLifecycleFilter('all')
    setRegionFilter('all')
    setUnreadOnly(false)
    setPinnedReadId(null)
    selectSubfilter('all')
    if (includeBroadAi) toggleIncludeBroadAi()
  }
  const leadCluster = visibleCluster
  const leadTracking = trackings[leadCluster.id]
  const leadStatus = leadTracking?.status ?? 'untracked'
  const leadPinned = Boolean(leadTracking?.pinned)
  const leadUnread = unreadCountByTopic[leadCluster.id] ?? 0
  const hasBilingual = leadCluster.cnStances.length > 0 && leadCluster.enStances.length > 0
  const leadPlatforms = Array.from(new Map(leadCluster.sources.map((source) => [displaySourceName(source), source])).values())
  const article = leadCluster.sources.length === 1 ? leadCluster.sources[0]
    : readingSource?.clusterId === leadCluster.id
      ? leadCluster.sources.find(({ id }) => id === readingSource.source.id) ?? null : null
  const distinctSummary = resolveDistinctSummary(leadCluster.headline, leadCluster.neutralSummary)
  const ranks = leadCluster.sources.flatMap(({ sourceRank }) => sourceRank && sourceRank > 0 ? [sourceRank] : [])
  const bestRank = ranks.length ? Math.min(...ranks) : null
  const toggleWatch = () => onSetTrackingStatus(
    leadCluster.id, leadStatus === 'watching' ? 'untracked' : 'watching',
  )
  const trackingActions = (
    <>
      <button type="button" onClick={() => onTogglePin(leadCluster.id)}>{leadPinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}</button>
      <button type="button" onClick={() => onSaveSnapshot(leadCluster.id)}>{t('pulse.saveSnapshot')}</button>
      {leadStatus === 'paused' || leadStatus === 'closed' || leadStatus === 'resolved' ? (
        <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'watching')}>{t('pulse.restoreAttention')}</button>
      ) : [1, 3, 7].map((days) => (
        <button key={days} type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'paused', { pauseDays: days })}>{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</button>
      ))}
      {leadStatus !== 'resolved' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'resolved')}>{t('pulse.flagProcessed')}</button>}
      {leadStatus !== 'closed' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'closed')}>{t('pulse.turnOffHotspot')}</button>}
      <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}>{t('pulse.viewChangeHistory')}</button>
    </>
  )

  const renderFrontPage = () => (
    frontPageBridge ? (
      <div className={frontMode === 'overview' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
        <FrontPageOverview
          settings={settings}
          category={category ?? undefined}
          customScope={customScope}
          lifecycleFilter={lifecycleFilter}
          regionFilter={regionFilter}
          unreadOnly={unreadOnly}
          subfilter={subfilter}
          includeBroadAi={includeBroadAi}
          readTopicIds={readTopicIds}
          onClearFilters={handleClearFrontFilters}
          revision={revision}
          refreshToken={frontPageTick}
          scrollRef={overviewScrollRef}
          onOpenTopic={(topicId) => void handleOpenTopicFromFrontPage(topicId)}
          onOpenDifference={handleOpenDifference}
          onToast={onToast}
        />
      </div>
    ) : null
  )

  const renderLeadHeader = () => (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
      <div className="gn-meta truncate text-[var(--ink-muted)] tabular-nums">
        {getClusterCategoryTheme(leadCluster).label} · {leadCluster.sources.length}{' '}{t('pulse.articleSource')}{' '}{formatRelativeTimeZh(leadCluster.updatedAt)}{t('github.renew')}{resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onOpenBriefing && (
          <EditorialButton
            variant="ghost"
            size="sm"
            icon={<Newspaper size={13} />}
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
        <EditorialButton variant="ghost" size="sm" icon={<Eye size={13} />}
          aria-pressed={leadStatus === 'watching'} onClick={toggleWatch}>
          {leadStatus === 'watching' ? t('pulse.following') : t('pulse.focusOn2')}
        </EditorialButton>
        <MoreActions label={t('pulse.moreHotSpots')}>{trackingActions}</MoreActions>
      </div>
    </div>
  )

  const renderTopicContent = () => (
    frontMode === 'overview' && frontPageBridge ? null : frontMode === 'list' ? (
      <p className="gn-caption px-6 py-4 text-[var(--ink-muted)]">{t('r30.reading.pickHotspot')}</p>
    ) : frontMode === 'difference' && differenceTarget ? (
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
    ) : article ? (
      <ReaderTabDeck
        topicMetrics={{ heatIndex: leadCluster.heatIndex, sourceUrls: leadCluster.sources.map((item) => item.url) }}
        source={article}
        startInPureMode={leadCluster.sources.length === 1}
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
            <button type="button" onClick={toggleWatch}>{leadStatus === 'watching' ? t('pulse.unfollow') : t('pulse.payAttentionToHotSpots')}</button>
            {trackingActions}
            <button type="button" onClick={() => onOpenChannels(article.platform, article.url, article.sourceLabel)}>{t('pulse.goToChannelBrowsing')}</button>
          </>
        ) : undefined}
      />
    ) : (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={detailScrollRef} className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
          <div key={leadCluster.id} className="animate-content-fade mx-auto max-w-[760px]">
          {renderLeadHeader()}
          <h1 className="font-editorial gn-headline mt-5 font-semibold tracking-[-0.025em] text-[var(--ink)]">
            <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
          </h1>
          {distinctSummary && <p className="gn-lead mt-3 text-[var(--ink-muted)]">
            <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
          </p>}
          {(leadStatus === 'watching' || leadPinned) && leadUnread > 0 && (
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
  )

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      peekItems={railClusters.slice(0, 8).map((cluster) => ({
        id: cluster.id,
        title: cluster.headline,
        ...(cluster.category ? { subtitle: cluster.category } : {}),
      }))}
      onPeekOpen={(item) => handleExplicitSelectCluster(item.id)}
      onPeekOpenInNewTab={(item) => openClusterInNewTab(item.id)}
      main={
        <section data-pulse-key-main="" aria-label={t('pulse.realTimeHotspotMainColumn')} className="gn-sheet flex h-full flex-col overflow-hidden">
          {viewToggle}
          {subfilters}
          <CoverageBlindspotStrip topicId={leadCluster.id} compact className="mx-4 mt-2" />
          {renderFrontPage()}
          {frontPageBridge ? frontMode !== 'overview' && (
            <div className="flex shrink-0 items-center border-b border-[var(--rule)] px-4 py-1.5">
              <EditorialButton size="sm" variant="ghost" onClick={backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>
            </div>
          ) : null}
          {renderTopicContent()}
        </section>
      }
      rail={
        <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={(value) => { setRegionFilter(value); setPinnedReadId(null) }} showRegions={showRegions}
          clusters={visibleRailClusters}
          lifecycleFilter={lifecycleFilter}
          onLifecycleFilterChange={setLifecycleFilter}
          selectedClusterId={leadCluster.id}
          keyboardCursorId={keyboardCursorId}
          sortMode={sortMode}
          onSortChange={setSortMode}
          trackings={trackings}
          unreadCountByTopic={unreadCountByTopic}
          onToggleWatch={toggleRailWatch}
          syncing={syncing}
          mutedCount={mutedCount}
          onOpenSourcesSettings={onOpenSourcesSettings}
          onSelectCluster={handleExplicitSelectCluster}
          onOpenClusterInNewTab={openClusterInNewTab}
          unreadOnly={unreadOnly}
          onToggleUnreadOnly={readState ? handleToggleUnreadOnly : undefined}
          unreadClusterCount={unreadClusterCount}
          onMarkAllRead={readState ? handleMarkAllRead : undefined}
          isClusterRead={readState ? isClusterRead : undefined}
          onToggleClusterRead={readState ? handleToggleClusterRead : undefined}
          hasMoreClusters={hasMoreClusters}
          onLoadMoreClusters={onLoadMoreClusters}
          canSortByGap={canSortByGap}
        />
      }
    />
  )
}
