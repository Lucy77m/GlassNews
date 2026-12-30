import { LiveWireRail } from './LiveWireRail'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

/** Share one control and keyboard contract between the empty and populated right rails. */
export function PulseFeedRail({ model, rail, topicId }: PulseWorkspaceParts & { topicId?: string }) {
  const {
    rightRailCollapsed, webViewSuppressed, settings, regionFilter, setRegionFilter,
    setPinnedReadId, showRegions, lifecycleFilter, setLifecycleFilter, sortMode, setSortMode,
    trackings, unreadCountByTopic, syncing, topicVisibility, onOpenRuleSettings, unreadOnly,
    readState, hasMoreClusters, onLoadMoreClusters,
  } = model
  const {
    visibleRailClusters, keyboardCursorId, toggleRailWatch, handleExplicitSelectCluster,
    openClusterInNewTab, handleToggleUnreadOnly, unreadClusterCount, handleMarkAllRead,
    isClusterRead, handleToggleClusterRead, canSortByGap,
  } = rail
  // The front page is open, not a story from this list. Nothing here is "current" until one is opened.
  const currentId = model.frontMode === 'overview' && model.frontPageBridge ? '' : topicId ?? ''
  const readControls = readState ? {
    onToggleUnreadOnly: handleToggleUnreadOnly,
    onMarkAllRead: handleMarkAllRead,
    isClusterRead,
    onToggleClusterRead: handleToggleClusterRead,
  } : {}
  return (
    <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={(value) => { setRegionFilter(value); setPinnedReadId(null) }} showRegions={showRegions}
      clusters={topicId ? visibleRailClusters : []}
      lifecycleFilter={lifecycleFilter}
      onLifecycleFilterChange={setLifecycleFilter}
      selectedClusterId={currentId}
      keyboardCursorId={topicId ? keyboardCursorId : undefined}
      sortMode={sortMode}
      onSortChange={setSortMode}
      trackings={trackings}
      unreadCountByTopic={unreadCountByTopic}
      onToggleWatch={toggleRailWatch}
      syncing={syncing}
      topicVisibility={topicVisibility}
      onOpenRuleSettings={onOpenRuleSettings}
      onSelectCluster={handleExplicitSelectCluster}
      onOpenClusterInNewTab={openClusterInNewTab}
      unreadOnly={unreadOnly}
      unreadClusterCount={unreadClusterCount}
      {...readControls}
      hasMoreClusters={hasMoreClusters}
      onLoadMoreClusters={onLoadMoreClusters}
      canSortByGap={canSortByGap}
    />
  )
}
