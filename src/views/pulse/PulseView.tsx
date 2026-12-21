import { EditorialButton } from '@/components/common/EditorialButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { SubfilterBar } from '@/components/common/SubfilterBar'
import { LiveWireRail } from './LiveWireRail'
import { ProgressWorkspace } from './ProgressWorkspace'
import { inSafeMode } from '@/platform/stability'
import { RadarWorkspace } from './RadarWorkspace'
import { RumorDeskWorkspace } from './RumorDeskWorkspace'
import { EntityArchiveWorkspace } from './EntityArchiveWorkspace'
import { type PulseViewProps } from './pulse-types'

import { usePulseNavigation } from './usePulseNavigation'
import { usePulseRail } from './usePulseRail'
import { PulseDetail } from './PulseDetail'
import { PulseEmptyFeed } from './PulseEmptyFeed'


export function PulseView(props: PulseViewProps) {
  const model = usePulseNavigation(props)
  const rail = usePulseRail(model)
  const {
    category,
    regionClusters,
    subfiltersModel,
    subfilter,
    selectSubfilter,
    isClusterRead,
    includeBroadAi,
    broadAiCount,
    toggleIncludeBroadAi,
    unreadClusterCount,
    handleExplicitSelectCluster,
    openClusterInNewTab,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    handleToggleClusterRead,
    toggleRailWatch,
    visibleCluster,
    setHidden,
    viewToggle,
    handleSelectFromRadar,
    canSortByGap,
  } = rail
  const {
    clusters,
    domainFilter,
    customTopic,
    onEditTopic,
    getTopicActions,
    onSubfilterMenuOpenChange,
    rightRailCollapsed,
    webViewSuppressed,
    settings,
    trackings,
    unreadCountByTopic,
    savedUrls,
    syncing,
    syncProgress,
    adapterStatuses,
    revision,
    mutedCount,
    onResetDomain,
    onToggleSaveArticle,
    onSyncAll,
    onOpenSourcesSettings,
    onSwitchNetworkMode,
    onCapture,
    onToast,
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
    viewMode,
    setViewMode,
    archiveEntity,
    archiveCandidates,
    lifecycleFilter,
    setLifecycleFilter,
    setPinnedReadId,
    showRegions,
  } = model
  if (inSafeMode && (viewMode === 'radar'||viewMode === 'entity-archive')) {
    return <EditorialButton onClick={()=>setViewMode('front')}>{t('r24.safe')} · {t('r24.home')}</EditorialButton>
  }
  if (viewMode === 'rumors') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <RumorDeskWorkspace revision={revision} onSelectTopic={handleSelectFromRadar} onToast={onToast} />
    </section>
  }

  if (viewMode === 'entity-archive') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <EntityArchiveWorkspace
        onExplore={() => setViewMode('front')}
        initialEntity={archiveEntity}
        candidateEntities={archiveCandidates}
        recentClusters={props.allClusters ?? clusters}
        revision={revision}
        rightRailCollapsed={rightRailCollapsed}
        onSelectTopic={handleSelectFromRadar}
        onToast={onToast}
      />
    </section>
  }

  if (viewMode === 'catch-up') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <ProgressWorkspace settings={settings} onExplore={() => setViewMode('front')} mode="catch-up" category={category ?? 'all'} revision={revision}
        savedUrls={savedUrls} onSave={onToggleSaveArticle} webViewSuppressed={webViewSuppressed} />
    </section>
  }

  if (viewMode === 'radar') {
    return (
      <section aria-label={t('pulse.24HourHotList')} className="gn-sheet flex h-full flex-col overflow-hidden">
        {viewToggle}
        <RadarWorkspace settings={settings} onExplore={() => setViewMode('front')} category={category ?? 'all'} revision={revision}
          savedUrls={savedUrls} onSave={onToggleSaveArticle} onSelectTopic={handleSelectFromRadar}
          webViewSuppressed={webViewSuppressed} />
      </section>
    )
  }
  const renderCustomTopic = (customTopic: NonNullable<PulseViewProps['customTopic']>) => (
    <div className="gn-caption flex shrink-0 items-center gap-2 border-b border-[var(--rule)] px-4 py-1.5"
      aria-label={t('pulse.topicRules')}>
      <strong className="max-w-[35%] shrink-0 truncate">{customTopic.label}</strong>
      <span className="min-w-0 flex-1 truncate text-[var(--ink-muted)]"
        title={customTopic.keywords.join('、')}>
        {CATEGORY_LABELS[customTopic.scope]} · {customTopic.keywords.join('、')}
        {customTopic.excludeKeywords?.length ? t('pulse.exclude') + customTopic.excludeKeywords.join('、') : ''}
      </span>
      <EditorialButton variant="ghost" size="sm" onClick={() => onEditTopic(customTopic.scope, customTopic)}>{t('pulse.editRules')}</EditorialButton>
    </div>
  )

  const subfilters = customTopic ? (
    renderCustomTopic(customTopic)
  ) : category && (category !== 'all' || subfiltersModel.topics.length > 0) ? (
    <SubfilterBar category={category} items={subfiltersModel.items} hidden={subfiltersModel.hidden}
      topics={subfiltersModel.topics} active={subfilter} total={regionClusters.length}
      onSelect={selectSubfilter} onCreate={() => onEditTopic(category)} onHide={(id) => setHidden(id, true)}
      onRestore={(id) => setHidden(id, false)} getTopicActions={getTopicActions}
      onMenuOpenChange={onSubfilterMenuOpenChange}
      broadAiCount={broadAiCount} includeBroadAi={includeBroadAi} onToggleIncludeBroadAi={toggleIncludeBroadAi} />
  ) : null

  if (!visibleCluster) {
    return (
      <SplitWorkspace
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label={t('pulse.realTimeHotspotMainColumn')}
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            {viewToggle}
            {subfilters}

            <PulseEmptyFeed clusters={clusters} domainFilter={domainFilter} regionFilter={regionFilter} showRegions={showRegions}
              networkMode={settings.sources.networkMode} syncing={syncing} syncProgress={syncProgress} adapterStatuses={adapterStatuses}
              clearLabel={unreadOnly ? t('pulse.viewAllHotSpots') : subfilter !== 'all' || regionFilter !== 'all' ? t('pulse.clearFilters') : t('pulse.returnToAllContent')}
              onClear={() => {
                if (unreadOnly) { setUnreadOnly(false); setPinnedReadId(null) }
                else if (subfilter !== 'all') selectSubfilter('all')
                else if (regionFilter !== 'all') setRegionFilter('all')
                else onResetDomain()
              }} onCapture={onCapture} onSyncAll={onSyncAll} onOpenSourcesSettings={onOpenSourcesSettings}
              onSwitchNetworkMode={onSwitchNetworkMode} />
          </section>
        }
        rail={
          <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={(value) => { setRegionFilter(value); setPinnedReadId(null) }} showRegions={showRegions}
            clusters={[]}
            lifecycleFilter={lifecycleFilter}
            onLifecycleFilterChange={setLifecycleFilter}
            selectedClusterId=""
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

  return <PulseDetail model={model} rail={rail} subfilters={subfilters} />
}
