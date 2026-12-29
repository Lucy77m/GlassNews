import { WorkspaceRecoveryView } from './WorkspaceRecoveryView'
import { ContentState } from '@/components/common/ContentState'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { showToast } from '@/lib/toast-store'
import { debateSessionFromRun } from '@/lib/debate-session'
import { isReminderMuted } from '@/lib/review-queue'
import { markAllTopicChangesRead, markSingleChangeRead } from '@/lib/workspace-actions'
import { updateWorkspace } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import {lazy,Suspense,useMemo,type ReactElement} from 'react'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { EditorialWorkspaceContext } from '@/lib/editorial-workspace'
import type { EditorialCurationContext } from '@/lib/editorial-curation-subject'
const AiDeskView=lazy(()=>import('@/views/ai-desk/AiDeskView').then(m=>({default:m.AiDeskView})))
const ChannelsView=lazy(()=>import('@/views/channels/ChannelsView').then(m=>({default:m.ChannelsView})))
const GitHubView=lazy(()=>import('@/views/github/GitHubView').then(m=>({default:m.GitHubView})))
const PulseView=lazy(()=>import('@/views/pulse/PulseView').then(m=>({default:m.PulseView})))
const WatchlistView = lazy(() => import('./lazy-collection-view'))
import type { DesktopWorkspace } from '../hooks/useDesktopWorkspace'
import { openRealtimeTopic } from '../open-topic'
import { useI18n } from '@/i18n/useI18n'

type ActiveViewRouterProps = Pick<DesktopWorkspace,
  | 'readState'
  | 'settings'
  | 'credentials'
  | 'workspaceHydrated'
  | 'persistence'
  | 'view'
  | 'githubLanguage'
  | 'githubTopic'
  | 'setAiDeskTab'
  | 'setWatchTab' | 'watchTab' | 'readingTarget' | 'clustersRevision' | 'ensureBackendCluster'
  | 'channelTarget'
  | 'channelMode'
  | 'setChannelMode'
  | 'newsstandFilter'
  | 'setNewsstandFilter'
  | 'syncingChannelKey'
  | 'activeCustomTopic'
  | 'domainFilter'
  | 'rightRailCollapsed'
  | 'setSelectedClusterId' | 'setDomainFilter'
  | 'setDrawer'
  | 'setQuickCaptureOpen'
  | 'setBriefingOpen'
  | 'alerts'
  | 'ledgerQueueFilter'
  | 'ledgerQueueToken'
  | 'adapterStatuses'
  | 'backendSyncing'
  | 'syncProgress'
  | 'syncingAdapterId'
  | 'hasMoreClusters'
  | 'loadMoreBackendClusters'
  | 'setBackendDebates'
  | 'backendDebateRuns'
  | 'debateRunning'
  | 'debateError'
  | 'retryDebateHistory'
  | 'syncAllSources'
  | 'handleSwitchNetworkMode'
  | 'syncSingleAdapter'
  | 'syncFolderFeeds'
  | 'openChannelEntry'
  | 'toggleChannelPin'
  | 'refreshChannel'
  | 'visibleChanges'
  | 'effectiveClusters'
  | 'keywordFiltered'
  | 'topicVisibility'
  | 'customTopicMatches'
  | 'filteredClusters'
  | 'activeCluster'
  | 'activeDebate'
  | 'runActiveDebate'
  | 'filteredCapsules'
  | 'allLedgerCapsules'
  | 'effectiveTrackings'
  | 'unreadCountByTopic'
  | 'savedArticles'
  | 'savedUrlSet'
  | 'hasConfiguredAiProvider'
  | 'debateModelReady'
  | 'debateModelBlockedReason'
  | 'webViewSuppressed'
  | 'navigateView'
  | 'openAiDeskDebate'
  | 'openChannelsAt'
  | 'handleDomainSelect'
  | 'openTopicEditor'
  | 'getTopicActions'
  | 'expandWorkspaceRightRail'
  | 'saveCapsule'
  | 'handleVerifyCapsule'
  | 'handleDeleteCapsule'
  | 'handleSnoozeCapsule'
  | 'handleResumeCapsule'
  | 'handleMuteReminders7d'
  | 'handleSetTrackingStatus'
  | 'handleTogglePin'
  | 'handleSaveSnapshot'
  | 'runOfflineSnapshotForArticle'
  | 'handleToggleSaveArticle'
  | 'handleUpdateSavedArticleMeta'
  | 'handleMarkArticleRead'
  | 'openTranslationSettings'
  | 'openSettingsTarget'
  | 'openSourcesSettings'
  | 'handleExportRecoveryReport'
  | 'handleBackupAndReset'
  | 'channelDirectory'
  | 'activeChannel'
  | 'activeAiTab'
  | 'swarmRunner'
  | 'swarmBacktest'
  | 'openSwarmForCluster'
  | 'applySuggestedSwarmModel'
  | 'openSwarmInterview'
>

export function ActiveViewRouter(props: ActiveViewRouterProps) {
  const { t } = useI18n()
  const { persistence, workspaceHydrated, view } = props
  const View = VIEW_ROUTES[view]
  const { readState, savedArticles, savedUrlSet, effectiveClusters, effectiveTrackings, handleSetTrackingStatus, handleToggleSaveArticle } = props
  const { domainFilter, filteredClusters, channelDirectory, activeChannel } = props
  const curation = useMemo((): EditorialCurationContext => {
    const names = new Map<string, string>()
    for (const entry of [...channelDirectory.entries, ...channelDirectory.customSubscriptions]) {
      if (entry.feedId) names.set('feed:' + entry.feedId, entry.label)
      else if (entry.key.startsWith('adapter:')) names.set(entry.key, entry.label)
    }
    return {
      names,
      category: view === 'realtime' ? domainFilter : undefined,
      visibleTopics: view === 'realtime' ? new Set(filteredClusters.map((cluster) => cluster.id)) : undefined,
      channelSource: view === 'channels' && activeChannel?.feedId ? 'feed:' + activeChannel.feedId : undefined,
    }
  }, [activeChannel?.feedId, channelDirectory, domainFilter, filteredClusters, view])
  const editorial = useMemo(() => isWindowsEditorialMenu() ? {
    readState, saved: savedArticles, savedUrls: savedUrlSet, clusters: effectiveClusters,
    trackings: effectiveTrackings, track: handleSetTrackingStatus, toggleSave: handleToggleSaveArticle, curation,
  } : undefined, [readState, savedArticles, savedUrlSet, effectiveClusters, effectiveTrackings, handleSetTrackingStatus, handleToggleSaveArticle, curation])
  return (
    <ErrorBoundary onHome={()=>props.navigateView('realtime')} key={view} scope={t('common.mainInterface')}>
      {persistence.recovery ? (
        <WorkspaceRecoveryView
          reason={persistence.recovery}
          onExport={props.handleExportRecoveryReport}
          onReset={props.handleBackupAndReset}
        />
      ) : !workspaceHydrated ? (
        <ContentState kind="loading" title={t('common.loadingLocalWorkbench')} />
      ) : (
        <div key={view} className="animate-content-fade h-full">
          <Suspense fallback={<ContentState kind="loading" title={t('common.loading')} />}>
            <EditorialWorkspaceContext.Provider value={editorial}>
              {View ? <View {...props} /> : null}
            </EditorialWorkspaceContext.Provider>
          </Suspense>
        </div>
      )}
    </ErrorBoundary>
  )
}

function RealtimeRoute(props: ActiveViewRouterProps) {
  return (
    <PulseView
      onSelectCategory={props.handleDomainSelect}
      revision={props.clustersRevision}
      onEnsureTopic={props.ensureBackendCluster}
      clusters={props.filteredClusters}
      allClusters={props.keywordFiltered.visible}
      domainFilter={props.domainFilter}
      customTopic={props.activeCustomTopic}
      customTopicMatches={props.customTopicMatches}
      onEditTopic={props.openTopicEditor}
      getTopicActions={props.getTopicActions}
      defaultLens={props.settings.reading.defaultLens}
      defaultSortMode={props.settings.reading.liveWireSort}
      rightRailCollapsed={props.rightRailCollapsed}
      onExpandRightRail={props.expandWorkspaceRightRail}
      webViewSuppressed={props.webViewSuppressed}
      settings={props.settings}
      credentials={props.credentials}
      trackings={props.effectiveTrackings}
      unreadCountByTopic={props.unreadCountByTopic}
      savedUrls={props.savedUrlSet}
      syncing={props.backendSyncing}
      syncProgress={props.syncProgress}
      adapterStatuses={props.adapterStatuses}
      hasMoreClusters={props.hasMoreClusters && props.effectiveClusters.length > 0}
      onLoadMoreClusters={props.loadMoreBackendClusters}
      topicVisibility={props.topicVisibility}
      onOpenRuleSettings={props.openSettingsTarget}
      onResetDomain={() => props.handleDomainSelect('all')}
      selectedClusterId={props.activeCluster?.id ?? ''}
      onSelectCluster={props.setSelectedClusterId}
      onSetTrackingStatus={props.handleSetTrackingStatus}
      onTogglePin={props.handleTogglePin}
      onSaveSnapshot={props.handleSaveSnapshot}
      onToggleSaveArticle={props.handleToggleSaveArticle}
      onSyncAll={() => void props.syncAllSources()}
      onSwitchNetworkMode={props.handleSwitchNetworkMode}
      onOpenChangeLog={(id) => props.setDrawer({ kind: 'changelog', clusterId: id })}
      onContrast={(id) => props.setDrawer({ kind: 'contrast', clusterId: id })}
      onDebate={props.openAiDeskDebate}
      onOpenChannels={props.openChannelsAt}
      onOpenSourcesSettings={props.openSourcesSettings}
      onCapture={() => props.setQuickCaptureOpen(true)}
      onOpenTranslationSettings={props.openTranslationSettings}
      onToast={showToast}
      onOpenBriefing={() => props.setBriefingOpen(true)}
      unreadAlertCount={props.alerts.length}
      readState={props.readState}
    />
  )
}

function ChannelsRoute(props: ActiveViewRouterProps) {
  return (
    <ChannelsView
      mode={props.channelMode}
      onModeChange={(next) => {
        props.setChannelMode(next)
        if (next === 'overview') {
          const readerWeb = getPlatformAdapter().desktop?.readerWeb
          if (readerWeb) void readerWeb.close()
        }
      }}
      directory={props.channelDirectory}
      newsstandFilter={props.newsstandFilter}
      onNewsstandFilterChange={props.setNewsstandFilter}
      pinnedChannelKeys={props.settings.navigation.pinnedChannels}
      adapterStatuses={props.adapterStatuses}
      settings={props.settings}
      rightRailCollapsed={props.rightRailCollapsed}
      webViewSuppressed={props.webViewSuppressed}
      activeChannel={props.activeChannel}
      initialSourceUrl={props.channelTarget?.sourceUrl}
      savedUrls={props.savedUrlSet}
      syncingAdapterId={props.syncingAdapterId}
      syncingChannelKey={props.syncingChannelKey}
      backendSyncing={props.backendSyncing}
      onSyncAdapter={props.syncSingleAdapter}
      onSyncFeedUrls={props.syncFolderFeeds}
      onRefreshChannel={props.refreshChannel}
      onTogglePinChannel={props.toggleChannelPin}
      onSelectChannel={props.openChannelEntry}
      onToggleSaveArticle={props.handleToggleSaveArticle}
      onOpenAiDeskForSource={(src) => {
        const matchedCluster = props.effectiveClusters.find((c) =>
          c.sources.some((item) => item.url === src.url),
        )
        if (matchedCluster) {
          props.openAiDeskDebate(matchedCluster.id)
        } else {
          props.setAiDeskTab('debate')
          props.navigateView('ai_desk')
        }
      }}
      onOpenSourcesSettings={props.openSourcesSettings}
      onOpenTranslationSettings={props.openTranslationSettings}
      onToast={showToast}
      readState={props.readState}
    />
  )
}

function GithubRoute(props: ActiveViewRouterProps) {
  return (
    <GitHubView language={props.githubLanguage} topic={props.githubTopic}
      collapsed={props.rightRailCollapsed} suppressed={props.webViewSuppressed}
      settings={props.settings}
      onOpenPatSettings={() => props.openSettingsTarget('github-pat')}
      onSelectTopic={(id) => void openRealtimeTopic(props, id)} />
  )
}

function WatchlistRoute(props: ActiveViewRouterProps) {
  return (
    <WatchlistView
      revision={props.clustersRevision}
      key={props.readingTarget?.requestId ?? props.readingTarget?.id} initialTarget={props.readingTarget}
      tab={props.watchTab}
      onTabChange={props.setWatchTab}
      clusters={props.effectiveClusters}
      settings={props.settings}
      trackings={props.effectiveTrackings}
      changes={props.visibleChanges}
      unreadCountByTopic={props.unreadCountByTopic}
      savedArticles={props.savedArticles}
      readState={props.readState}
      rightRailCollapsed={props.rightRailCollapsed}
      webViewSuppressed={props.webViewSuppressed}
      onSelectClusterInRealtime={(id) => void openRealtimeTopic(props, id)}
      onSetTrackingStatus={props.handleSetTrackingStatus}
      onTogglePin={props.handleTogglePin}
      onSaveSnapshot={props.handleSaveSnapshot}
      onMarkChangeRead={(changeId) =>
        updateWorkspace((current) => markSingleChangeRead(current, changeId, undefined, props.visibleChanges))
      }
      onMarkAllTopicChangesRead={(topicId) =>
        updateWorkspace((current) => markAllTopicChangesRead(current, topicId, undefined, props.visibleChanges))
      }
      onToggleSaveArticle={props.handleToggleSaveArticle}
      onMarkArticleRead={props.handleMarkArticleRead}
      onUpdateSavedArticleMeta={props.handleUpdateSavedArticleMeta}
      onRetryOfflineSnapshot={props.runOfflineSnapshotForArticle}
      onOpenDebate={props.openAiDeskDebate}
      onOpenTranslationSettings={props.openTranslationSettings}
      onGoRealtime={() => props.navigateView('realtime')}
      onGoChannels={() => props.navigateView('channels')}
      onToast={showToast}
      hasMoreClusters={props.hasMoreClusters}
      onLoadMoreClusters={props.loadMoreBackendClusters}
    />
  )
}

function AiDeskRoute(props: ActiveViewRouterProps) {
  return (
    <Suspense fallback={<p role="status">{'…'}</p>}><AiDeskView
      tab={props.activeAiTab}
      hasAiProvider={props.hasConfiguredAiProvider}
      debateModelReady={props.debateModelReady}
      debateModelBlockedReason={props.debateModelBlockedReason}
      onOpenModelSettings={props.openTranslationSettings}
      onGoRealtime={() => props.navigateView('realtime')}
      onOpenSwarm={(clusterId) => props.openSwarmForCluster(clusterId)}
      swarmRunner={props.swarmRunner}
      swarmBacktest={props.swarmBacktest}
      swarmStepHour={props.settings.reading.swarmStepHour}
      onApplySuggestedSwarmModel={props.applySuggestedSwarmModel}
      onSwarmInterview={props.openSwarmInterview}
      clusters={props.filteredClusters}
      activeCluster={props.activeCluster}
      activeDebate={props.activeDebate}
      rightRailCollapsed={props.rightRailCollapsed}
      onExpandRightRail={props.expandWorkspaceRightRail}
      onSelectCluster={props.setSelectedClusterId}
      onResetDomain={() => props.handleDomainSelect('all')}
      onSaveCapsule={props.saveCapsule}
      onRunDebate={() => void props.runActiveDebate()}
      debateRunning={props.debateRunning}
      debateError={props.debateError}
      onReloadDebateRuns={props.retryDebateHistory}
      debateRuns={props.backendDebateRuns}
      debateMaxRounds={props.settings.byok.debateMaxRounds}
      onRestoreDebateRun={(run) => {
        const session = debateSessionFromRun(run)
        if (session) {
          props.setBackendDebates((current) => ({ ...current, [run.topicId]: session }))
        }
      }}
      capsules={props.filteredCapsules}
      ledgerCapsules={props.allLedgerCapsules}
      ledgerClusters={props.effectiveClusters}
      ledgerQueueFilter={props.ledgerQueueFilter}
      ledgerQueueToken={props.ledgerQueueToken}
      showDueBanner={
        props.settings.reminders.inAppDueBanner &&
        !isReminderMuted(props.settings.reminders.mutedUntil)
      }
      onMuteReminders7d={props.handleMuteReminders7d}
      onVerifyCapsule={props.handleVerifyCapsule}
      onSnoozeCapsule={props.handleSnoozeCapsule}
      onResumeCapsule={props.handleResumeCapsule}
      onDeleteCapsule={props.handleDeleteCapsule}
      onCorrectDueDate={(id, dueAt) =>
        updateWorkspace((current) => ({
          ...current,
          capsules: current.capsules.map((capsule) =>
            capsule.id === id ? { ...capsule, dueAt } : capsule,
          ),
        }))
      }
      onToast={showToast}
    /></Suspense>
  )
}

const VIEW_ROUTES: Record<string, (props: ActiveViewRouterProps) => ReactElement> = {
  realtime: RealtimeRoute,
  channels: ChannelsRoute,
  github: GithubRoute,
  watchlist: WatchlistRoute,
  ai_desk: AiDeskRoute,
}
