import { Plus, RefreshCw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { QuickSetupStrip } from '@/components/pulse/QuickSetupStrip'
import { GlassButton } from '@/components/liquid-glass'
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
import { classifySyncFailure } from '@/core/state-honesty-pure'
import type { I18nKey } from '@/i18n'

import { usePulseNavigation } from './usePulseNavigation'
import { usePulseRail } from './usePulseRail'
import { PulseDetail } from './PulseDetail'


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
      <ProgressWorkspace settings={settings} mode="catch-up" category={category ?? 'all'} revision={revision}
        savedUrls={savedUrls} onSave={onToggleSaveArticle} webViewSuppressed={webViewSuppressed} />
    </section>
  }

  if (viewMode === 'radar') {
    return (
      <section aria-label={t('pulse.24HourHotList')} className="gn-sheet flex h-full flex-col overflow-hidden">
        {viewToggle}
        <RadarWorkspace settings={settings} category={category ?? 'all'} revision={revision}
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
    const isFilteredEmpty = domainFilter !== 'all' || clusters.length > 0
    const globalAdapters = adapterStatuses.filter((item) => item.enabled && item.networkTier === 'global')
    const failedGlobalAdapters = globalAdapters.filter((item) => Boolean(item.lastError) || item.consecutiveFailures > 0)
    const hasOverseasClusters = clusters.some((cluster) => cluster.sources.some((source) => source.region === 'en'))
    const overseasEmpty = showRegions && regionFilter === 'en' && !syncing && !hasOverseasClusters && failedGlobalAdapters.length > 0
    const failureCategoryKeys: Record<string, I18nKey> = {
      certificate: 'pulse.syncFailCertificate',
      proxy: 'pulse.syncFailProxy',
      timeout: 'pulse.syncFailTimeout',
      auth: 'pulse.syncFailAuth',
      rate_limit: 'pulse.syncFailRateLimit',
      dns: 'pulse.syncFailDns',
      network: 'pulse.syncFailNetwork',
      empty: 'pulse.syncFailEmpty',
      unknown: 'pulse.syncFailUnknown',
    }
    const failureCategoryCounts = new Map<string, number>()
    for (const adapter of failedGlobalAdapters) {
      const category = classifySyncFailure(adapter.lastError, adapter.errorKind)
      failureCategoryCounts.set(category, (failureCategoryCounts.get(category) ?? 0) + 1)
    }
    const syncProgressText = syncProgress && syncProgress.total > 0
      ? t('settings.syncingWithCount', {
          completed: Math.min(syncProgress.completed, syncProgress.total),
          total: syncProgress.total,
        })
      : null
    const renderOverseasFailure = () => (
      <div className="mx-auto w-full max-w-[520px] text-center" data-overseas-failure="">
        <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
          {t('pulse.overseasEmptyTitle', { failed: failedGlobalAdapters.length, total: globalAdapters.length })}
        </h1>
        <p className="gn-body mt-2 text-[var(--ink-muted)]">
          {t('pulse.overseasEmptySummary', {
            reasons: Array.from(failureCategoryCounts.entries())
              .map(([category, count]) => `${t(failureCategoryKeys[category] ?? 'pulse.syncFailUnknown')} ${count}`)
              .join(' · '),
          })}
        </p>
        <ul className="gn-meta mx-auto mt-3 max-w-[440px] space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-left text-[var(--ink-muted)]">
          {failedGlobalAdapters.slice(0, 4).map((adapter) => (
            <li key={adapter.adapterId} className="break-words">
              <span className="font-medium text-[var(--ink)]">{adapter.label}</span>
              {' · '}
              {adapter.lastError ?? t('pulse.syncFailUnknown')}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <EditorialButton variant="secondary" size="md" onClick={onOpenSourcesSettings}>{t('pulse.checkNetworkAndProxy')}</EditorialButton>
          <EditorialButton variant="secondary" size="md" onClick={onSyncAll}>{t('pulse.r17.retry')}</EditorialButton>
          {onSwitchNetworkMode && (
            <EditorialButton variant="ghost" size="md" onClick={() => onSwitchNetworkMode('cn-direct')}>{t('pulse.switchBackToDomesticDirect')}</EditorialButton>
          )}
        </div>
      </div>
    )
    const renderEmptyFeed = () => (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
      {syncing && clusters.length === 0 ? (
        <div className="mx-auto w-full max-w-[680px] space-y-5" aria-busy="true">
          <div className="gn-caption inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-[var(--ink-muted)]">
            <RefreshCw size={13} className="animate-spin text-[var(--accent)]" aria-hidden />
            <span>
              {syncProgressText ?? (settings.sources.networkMode === 'global'
                ? t('pulse.synchronizingGlobalAllSourceAnd')
                : t('pulse.directlyConnectingToObtainDomestic'))}
            </span>
          </div>
          <div className="h-9 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="grid grid-cols-2 gap-4 pt-4">
            <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
            <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
          </div>
        </div>
      ) : overseasEmpty ? (
        renderOverseasFailure()
      ) : isFilteredEmpty ? (
        <div className="max-w-md text-center">
          <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.thereAreCurrentlyNoHot2')}</h1>
          <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.youCanSwitchFilterConditions')}</p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <EditorialButton variant="secondary" size="md" onClick={() => {
              if (unreadOnly) { setUnreadOnly(false); setPinnedReadId(null) }
              else if (subfilter !== 'all') selectSubfilter('all')
              else if (regionFilter !== 'all') setRegionFilter('all')
              else onResetDomain()
            }}>{unreadOnly ? t('pulse.viewAllHotSpots') : subfilter !== 'all' || regionFilter !== 'all' ? t('pulse.clearFilters') : t('pulse.returnToAllContent')}</EditorialButton>
            <GlassButton
              size="sm"
              material="tinted"
              pull={false}
              icon={<Plus size={14} />}
              iconPosition="start"
              onClick={onCapture}
              className="bg-[var(--accent)] text-[var(--surface)]"
            >{t('modals.importMaterial')}</GlassButton>
          </div>
        </div>
      ) : (
        <div className="max-w-md text-center">
          <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.currentlyOfflineAndNoLocal')}</h1>
          <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.pleaseCheckTheNetworkConnection')}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <GlassButton
              size="sm"
              material="tinted"
              pull={false}
              icon={<RefreshCw size={14} />}
              iconPosition="start"
              onClick={onSyncAll}
              className="bg-[var(--accent)] text-[var(--surface)]"
            >{t('pulse.reacquireHotspot')}</GlassButton>
            <EditorialButton variant="secondary" size="md" onClick={onCapture}>{t('modals.importMaterial')}</EditorialButton>
          </div>
        </div>
      )}
      </div>
    )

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
            <QuickSetupStrip settings={settings} onSwitchNetworkMode={onSwitchNetworkMode} />
            {renderEmptyFeed()}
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
