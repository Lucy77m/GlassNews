import { useMemo } from 'react'
import { FrontPageOverview } from './FrontPageOverview'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseScopedFrontPage({ model, rail }: PulseWorkspaceParts) {
  const {
    settings, domainFilter, clusters, allClusters, lifecycleFilter, regionFilter, unreadOnly, readState, revision,
    frontMode, frontPageTick, overviewScrollRef, handleOpenTopicFromFrontPage, handleOpenDifference,
    restoreOverviewScroll, onToast, setLifecycleFilter, setRegionFilter, setUnreadOnly, setPinnedReadId,
  } = model
  const { category, subfilter, includeBroadAi, selectSubfilter, toggleIncludeBroadAi } = rail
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
  const handleClearFrontFilters = () => {
    setLifecycleFilter('all')
    setRegionFilter('all')
    setUnreadOnly(false)
    setPinnedReadId(null)
    selectSubfilter('all')
    if (includeBroadAi) toggleIncludeBroadAi()
  }
  return (
      <div className={frontMode === 'overview' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
        <FrontPageOverview
          settings={settings}
          digest={domainFilter === 'all' && lifecycleFilter === 'all' && regionFilter === 'all'
            && !unreadOnly && subfilter === 'all' ? allClusters : undefined}
          onSelectCategory={model.onSelectCategory}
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
          topicOf={(topicId) => (allClusters ?? clusters).find(({ id }) => id === topicId)}
          onContentShown={restoreOverviewScroll}
          onOpenTopic={(topicId) => void handleOpenTopicFromFrontPage(topicId)}
          onOpenDifference={handleOpenDifference}
          onToast={onToast}
          onOpenBriefing={model.onOpenBriefing}
          unreadAlertCount={model.unreadAlertCount}
        />
      </div>
  )
}
