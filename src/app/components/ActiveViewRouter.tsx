import { WorkspaceRecoveryView } from './WorkspaceRecoveryView'
import { ContentState } from '@/components/common/ContentState'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { showToast } from '@/lib/toast-store'
import { debateSessionFromRun } from '@/lib/debate-session'
import { isReminderMuted } from '@/lib/review-queue'
import { markAllTopicChangesRead, markSingleChangeRead } from '@/lib/workspace-actions'
import { CATEGORY_LABELS, isCustomCategoryKey } from '@/lib/workspace-filters'
import { updateWorkspace } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import {lazy,Suspense} from 'react'
const AiDeskView=lazy(()=>import('@/views/ai-desk/AiDeskView').then(m=>({default:m.AiDeskView})))
const ChannelsView=lazy(()=>import('@/views/channels/ChannelsView').then(m=>({default:m.ChannelsView})))
const GitHubView=lazy(()=>import('@/views/github/GitHubView').then(m=>({default:m.GitHubView})))
const PulseView=lazy(()=>import('@/views/pulse/PulseView').then(m=>({default:m.PulseView})))
// WatchlistView 保持静态导入：其模块名含品牌词，动态 import 字符串会被文案守卫误判为外露词。
import { WatchlistView } from '@/views/watchlist/WatchlistView'
import type { DesktopWorkspace } from '../hooks/useDesktopWorkspace'
import { useI18n } from '@/i18n/useI18n'

export function ActiveViewRouter({
  readState, clustersRevision, ensureBackendCluster,
  settings,
  credentials,
  workspaceHydrated,
  persistence,
  view,
  githubLanguage,
  githubTopic,
  setAiDeskTab,
  watchTab, readingTarget,
  channelTarget,
  channelMode,
  setChannelMode,
  newsstandFilter,
  setNewsstandFilter,
  syncingChannelKey,
  setCategoryMenuOpen,
  activeCustomTopic,
  domainFilter,
  rightRailCollapsed,
  setSelectedClusterId,
  setDrawer,
  setQuickCaptureOpen,
  setBriefingOpen,
  alerts,
  ledgerQueueFilter,
  ledgerQueueToken,
  adapterStatuses,
  backendSyncing,
  syncingAdapterId,
  hasMoreClusters,
  loadMoreBackendClusters,
  setBackendDebates,
  backendDebateRuns,
  debateRunning,
  debateError,
  syncAllSources,
  handleSwitchNetworkMode,
  syncSingleAdapter,
  syncFolderFeeds,
  openChannelEntry,
  toggleChannelPin,
  refreshChannel,
  visibleChanges,
  effectiveClusters,
  keywordFiltered,
  customTopicMatches,
  filteredClusters,
  activeCluster,
  activeDebate,
  runActiveDebate,
  filteredCapsules,
  effectiveTrackings,
  unreadCountByTopic,
  savedArticles,
  savedUrlSet,
  hasConfiguredAiProvider,
  webViewSuppressed,
  navigateView,
  openAiDeskDebate,
  openChannelsAt,
  handleDomainSelect,
  openTopicEditor,
  getTopicActions,
  expandWorkspaceRightRail,
  saveCapsule,
  handleVerifyCapsule,
  handleDeleteCapsule,
  handleSnoozeCapsule,
  handleResumeCapsule,
  handleMuteReminders7d,
  handleSetTrackingStatus,
  handleTogglePin,
  handleSaveSnapshot,
  runOfflineSnapshotForArticle,
  handleToggleSaveArticle,
  handleUpdateSavedArticleMeta,
  handleMarkArticleRead,
  openTranslationSettings,
  openSourcesSettings,
  handleExportRecoveryReport,
  handleBackupAndReset,
  channelDirectory,
  activeChannel,
  activeAiTab,
  swarmRunner,
  swarmBacktest,
  openSwarmForCluster,
  applySuggestedSwarmModel,
  openSwarmInterview,
}: Pick<DesktopWorkspace,
  | 'readState'
  | 'settings'
  | 'credentials'
  | 'workspaceHydrated'
  | 'persistence'
  | 'view'
  | 'githubLanguage'
  | 'githubTopic'
  | 'setAiDeskTab'
  | 'watchTab' | 'readingTarget' | 'clustersRevision' | 'ensureBackendCluster'
  | 'channelTarget'
  | 'channelMode'
  | 'setChannelMode'
  | 'newsstandFilter'
  | 'setNewsstandFilter'
  | 'syncingChannelKey'
  | 'setCategoryMenuOpen'
  | 'activeCustomTopic'
  | 'domainFilter'
  | 'rightRailCollapsed'
  | 'setSelectedClusterId'
  | 'setDrawer'
  | 'setQuickCaptureOpen'
  | 'setBriefingOpen'
  | 'alerts'
  | 'ledgerQueueFilter'
  | 'ledgerQueueToken'
  | 'adapterStatuses'
  | 'backendSyncing'
  | 'syncingAdapterId'
  | 'hasMoreClusters'
  | 'loadMoreBackendClusters'
  | 'setBackendDebates'
  | 'backendDebateRuns'
  | 'debateRunning'
  | 'debateError'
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
  | 'customTopicMatches'
  | 'filteredClusters'
  | 'activeCluster'
  | 'activeDebate'
  | 'runActiveDebate'
  | 'filteredCapsules'
  | 'effectiveTrackings'
  | 'unreadCountByTopic'
  | 'savedArticles'
  | 'savedUrlSet'
  | 'hasConfiguredAiProvider'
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
>) {
  const { t } = useI18n()
  return (
      <ErrorBoundary key={view} scope={t('common.mainInterface')}>
        {persistence.recovery ? (
          <WorkspaceRecoveryView
            reason={persistence.recovery}
            onExport={handleExportRecoveryReport}
            onReset={handleBackupAndReset}
          />
        ) : !workspaceHydrated ? (
          <ContentState title={t('common.loadingLocalWorkbench')} />
        ) : (
          <div key={view} className="animate-content-fade h-full">
            <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
            {view === 'realtime' && (
              <PulseView
                revision={clustersRevision}
                onEnsureTopic={ensureBackendCluster}
                clusters={filteredClusters}
                domainFilter={domainFilter}
                customTopic={activeCustomTopic}
                customTopicMatches={customTopicMatches}
                onEditTopic={openTopicEditor}
                getTopicActions={getTopicActions}
                onSubfilterMenuOpenChange={setCategoryMenuOpen}
                defaultLens={settings.reading.defaultLens}
                defaultSortMode={settings.reading.liveWireSort}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                settings={settings}
                credentials={credentials}
                trackings={effectiveTrackings}
                unreadCountByTopic={unreadCountByTopic}
                savedUrls={savedUrlSet}
                syncing={backendSyncing}
                hasMoreClusters={hasMoreClusters}
                onLoadMoreClusters={loadMoreBackendClusters}
                mutedCount={keywordFiltered.mutedCount}
                onResetDomain={() => handleDomainSelect('all')}
                selectedClusterId={activeCluster?.id ?? ''}
                onSelectCluster={setSelectedClusterId}
                onSetTrackingStatus={handleSetTrackingStatus}
                onTogglePin={handleTogglePin}
                onSaveSnapshot={handleSaveSnapshot}
                onToggleSaveArticle={handleToggleSaveArticle}
                onSyncAll={() => void syncAllSources()}
                onSwitchNetworkMode={handleSwitchNetworkMode}
                onOpenChangeLog={(id) => setDrawer({ kind: 'changelog', clusterId: id })}
                onContrast={(id) => setDrawer({ kind: 'contrast', clusterId: id })}
                onDebate={openAiDeskDebate}
                onOpenChannels={openChannelsAt}
                onOpenSourcesSettings={openSourcesSettings}
                onCapture={() => setQuickCaptureOpen(true)}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
                onOpenBriefing={() => setBriefingOpen(true)}
                unreadAlertCount={alerts.length}
                readState={readState}
              />
            )}

            {view === 'channels' && (
              <ChannelsView
                mode={channelMode}
                onModeChange={(next) => {
                  setChannelMode(next)
                  if (next === 'overview') {
                    const readerWeb = getPlatformAdapter().desktop?.readerWeb
                    if (readerWeb) void readerWeb.close()
                  }
                }}
                directory={channelDirectory}
                newsstandFilter={newsstandFilter}
                onNewsstandFilterChange={setNewsstandFilter}
                pinnedChannelKeys={settings.navigation.pinnedChannels}
                adapterStatuses={adapterStatuses}
                settings={settings}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                activeChannel={activeChannel}
                initialSourceUrl={channelTarget?.sourceUrl}
                savedUrls={savedUrlSet}
                syncingAdapterId={syncingAdapterId}
                syncingChannelKey={syncingChannelKey}
                backendSyncing={backendSyncing}
                onSyncAdapter={syncSingleAdapter}
                onSyncFeedUrls={syncFolderFeeds}
                onRefreshChannel={refreshChannel}
                onTogglePinChannel={toggleChannelPin}
                onSelectChannel={openChannelEntry}
                onToggleSaveArticle={handleToggleSaveArticle}
                onOpenAiDeskForSource={(src) => {
                  const matchedCluster = effectiveClusters.find((c) =>
                    c.sources.some((item) => item.url === src.url),
                  )
                  if (matchedCluster) {
                    openAiDeskDebate(matchedCluster.id)
                  } else {
                    setAiDeskTab('debate')
                    navigateView('ai_desk')
                  }
                }}
                onOpenSourcesSettings={openSourcesSettings}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
                readState={readState}
              />
            )}

            {view === 'github' && (
              <GitHubView language={githubLanguage} topic={githubTopic}
                collapsed={rightRailCollapsed} suppressed={webViewSuppressed}
                settings={settings} onSources={openSourcesSettings}
                onSelectTopic={(id) => { setSelectedClusterId(id); navigateView('realtime') }} />
            )}
            {view === 'watchlist' && (
              <WatchlistView
                revision={clustersRevision}
                key={readingTarget?.id} initialTarget={readingTarget}
                tab={watchTab}
                clusters={effectiveClusters}
                settings={settings}
                trackings={effectiveTrackings}
                changes={visibleChanges}
                unreadCountByTopic={unreadCountByTopic}
                savedArticles={savedArticles}
                readState={readState}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                onSelectClusterInRealtime={(id) => {
                  setSelectedClusterId(id)
                  navigateView('realtime')
                }}
                onSetTrackingStatus={handleSetTrackingStatus}
                onTogglePin={handleTogglePin}
                onSaveSnapshot={handleSaveSnapshot}
                onMarkChangeRead={(changeId) =>
                  updateWorkspace((current) => markSingleChangeRead(current, changeId))
                }
                onMarkAllTopicChangesRead={(topicId) =>
                  updateWorkspace((current) => markAllTopicChangesRead(current, topicId))
                }
                onToggleSaveArticle={handleToggleSaveArticle}
                onMarkArticleRead={handleMarkArticleRead}
                onUpdateSavedArticleMeta={handleUpdateSavedArticleMeta}
                onRetryOfflineSnapshot={runOfflineSnapshotForArticle}
                onOpenDebate={openAiDeskDebate}
                onOpenTranslationSettings={openTranslationSettings}
                onGoRealtime={() => navigateView('realtime')}
                onGoChannels={() => navigateView('channels')}
                onToast={showToast}
                hasMoreClusters={hasMoreClusters}
                onLoadMoreClusters={loadMoreBackendClusters}
              />
            )}

            {view === 'ai_desk' && (
              <Suspense fallback={<p role="status">{t('common.loading')}</p>}><AiDeskView
                tab={activeAiTab}
                hasAiProvider={hasConfiguredAiProvider}
                onOpenModelSettings={openTranslationSettings}
                onGoRealtime={() => navigateView('realtime')}
                onOpenSwarm={(clusterId) => openSwarmForCluster(clusterId)}
                swarmRunner={swarmRunner}
                swarmBacktest={swarmBacktest}
                swarmStepHour={settings.reading.swarmStepHour}
                onApplySuggestedSwarmModel={applySuggestedSwarmModel}
                onSwarmInterview={openSwarmInterview}
                clusters={filteredClusters}
                activeCluster={activeCluster}
                activeDebate={activeDebate}
                rightRailCollapsed={rightRailCollapsed}
                onExpandRightRail={expandWorkspaceRightRail}
                onSelectCluster={setSelectedClusterId}
                onResetDomain={() => handleDomainSelect('all')}
                onSaveCapsule={saveCapsule}
                onRunDebate={() => void runActiveDebate()}
                debateRunning={debateRunning}
                debateError={debateError}
                debateRuns={backendDebateRuns}
                debateMaxRounds={settings.byok.debateMaxRounds}
                onRestoreDebateRun={(run) => {
                  const session = debateSessionFromRun(run)
                  if (session) {
                    setBackendDebates((current) => ({ ...current, [run.topicId]: session }))
                  }
                }}
                capsules={filteredCapsules}
                domainLabel={
                  domainFilter === 'all' ? undefined : activeCustomTopic?.label ?? CATEGORY_LABELS[isCustomCategoryKey(domainFilter) ? 'all' : domainFilter]
                }
                ledgerQueueFilter={ledgerQueueFilter}
                ledgerQueueToken={ledgerQueueToken}
                showDueBanner={
                  settings.reminders.inAppDueBanner &&
                  !isReminderMuted(settings.reminders.mutedUntil)
                }
                onMuteReminders7d={handleMuteReminders7d}
                onVerifyCapsule={handleVerifyCapsule}
                onSnoozeCapsule={handleSnoozeCapsule}
                onResumeCapsule={handleResumeCapsule}
                onDeleteCapsule={handleDeleteCapsule}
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
            )}
            </Suspense>
          </div>
        )}
      </ErrorBoundary>
  )
}
