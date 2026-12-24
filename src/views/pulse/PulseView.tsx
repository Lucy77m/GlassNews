import type { ReactNode } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { SubfilterBar } from '@/components/common/SubfilterBar'
import { updateSettings } from '@/settings/store'
import { type PulseViewProps } from './pulse-types'
import { usePulseNavigation } from './usePulseNavigation'
import { usePulseRail } from './usePulseRail'
import { PulseDetail } from './PulseDetail'
import { PulseEmptyFeed } from './PulseEmptyFeed'
import { PulseFeedRail } from './PulseFeedRail'
import { PulseSecondaryView } from './PulseSecondaryView'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseView(props: PulseViewProps) {
  const model = usePulseNavigation(props)
  const rail = usePulseRail(model)
  if (model.viewMode !== 'front') return <PulseSecondaryView model={model} rail={rail} />
  const subfilters = <PulseCategoryControls model={model} rail={rail} />
  const { railClusters, visibleCluster, handleExplicitSelectCluster, openClusterInNewTab } = rail
  // The list keeps its place in the tree, so a filter that empties it does not close its own panel.
  return (
    <SplitWorkspace
      collapsed={model.rightRailCollapsed}
      peekItems={visibleCluster && railClusters.slice(0, 8).map((cluster) => ({
        id: cluster.id,
        title: cluster.headline,
        ...(cluster.category ? { subtitle: cluster.category } : {}),
      }))}
      onPeekOpen={(item) => handleExplicitSelectCluster(item.id)}
      onPeekOpenInNewTab={(item) => openClusterInNewTab(item.id)}
      main={visibleCluster
        ? <PulseDetail model={model} rail={rail} subfilters={subfilters} />
        : <PulseEmptyMain model={model} rail={rail} subfilters={subfilters} />}
      rail={<PulseFeedRail model={model} rail={rail} topicId={visibleCluster?.id} />}
    />
  )
}

function PulseCategoryControls({ model, rail }: PulseWorkspaceParts) {
  const { customTopic, onEditTopic, getTopicActions, onSubfilterMenuOpenChange, t } = model
  const {
    category, subfiltersModel, subfilter, regionClusters, selectSubfilter, setHidden,
    broadAiCount, includeBroadAi, toggleIncludeBroadAi,
  } = rail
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

  return customTopic ? (
    renderCustomTopic(customTopic)
  ) : category && (category !== 'all' || subfiltersModel.topics.length > 0) ? (
    <SubfilterBar category={category} items={subfiltersModel.items} hidden={subfiltersModel.hidden}
      topics={subfiltersModel.topics} active={subfilter} total={regionClusters.length}
      onSelect={selectSubfilter} onCreate={() => onEditTopic(category)} onHide={(id) => setHidden(id, true)}
      onRestore={(id) => setHidden(id, false)} getTopicActions={getTopicActions}
      onMenuOpenChange={onSubfilterMenuOpenChange}
      broadAiCount={broadAiCount} includeBroadAi={includeBroadAi} onToggleIncludeBroadAi={toggleIncludeBroadAi} />
  ) : null
}

function PulseEmptyMain({ model, rail, subfilters }: PulseWorkspaceParts & { subfilters: ReactNode }) {
  const {
    clusters, domainFilter, regionFilter, showRegions, settings, syncing, syncProgress,
    adapterStatuses, onCapture, onSyncAll, onOpenSourcesSettings, onSwitchNetworkMode,
    onResetDomain, setPinnedReadId, setRegionFilter, t, unreadOnly, setUnreadOnly,
    lifecycleFilter, setLifecycleFilter,
  } = model
  const { selectSubfilter, subfilter, viewToggle } = rail
  const hidesUnverified = settings.reading.hideUnverifiedRumorsInWire === true
  const listFiltered = regionFilter !== 'all' || lifecycleFilter !== 'all' || (hidesUnverified && clusters.length > 0)
  const clearLabel = unreadOnly ? t('pulse.viewAllHotSpots')
    : subfilter !== 'all' || listFiltered ? t('pulse.clearFilters') : t('pulse.returnToAllContent')
  const clearFilters = () => {
    if (unreadOnly) { setUnreadOnly(false); setPinnedReadId(null) }
    else if (subfilter !== 'all') selectSubfilter('all')
    else if (listFiltered) {
      setRegionFilter('all')
      setLifecycleFilter('all')
      if (hidesUnverified) updateSettings((current) => ({ ...current, reading: { ...current.reading, hideUnverifiedRumorsInWire: false } }))
    }
    else onResetDomain()
  }
  return (
    <section
      aria-label={t('pulse.realTimeHotspotMainColumn')}
      className="gn-sheet flex h-full flex-col overflow-hidden"
    >
      {viewToggle}
      {subfilters}
      <PulseEmptyFeed clusters={clusters} domainFilter={domainFilter} regionFilter={regionFilter} showRegions={showRegions}
        networkMode={settings.sources.networkMode} syncing={syncing} syncProgress={syncProgress} adapterStatuses={adapterStatuses}
        clearLabel={clearLabel} onClear={clearFilters} onCapture={onCapture}
        onSyncAll={onSyncAll} onOpenSourcesSettings={onOpenSourcesSettings}
        onSwitchNetworkMode={onSwitchNetworkMode} />
    </section>
  )
}
