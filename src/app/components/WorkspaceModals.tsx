import { getPlatformAdapter } from '@/platform'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { debateSessionFromRun } from '@/lib/debate-session'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { ToastViewport } from '@/components/common/ToastViewport'
import { showToast } from '@/lib/toast-store'
import {lazy,Suspense} from 'react'
const CustomTopicPopover=lazy(()=>import('@/components/modals/CustomTopicPopover').then(m=>({default:m.CustomTopicPopover})))
const ChangeLogDrawer=lazy(()=>import('@/components/drawers/ChangeLogDrawer').then(m=>({default:m.ChangeLogDrawer})))
const ContrastDrawer=lazy(()=>import('@/components/drawers/ContrastDrawer').then(m=>({default:m.ContrastDrawer})))
const InterviewDrawer=lazy(()=>import('@/components/drawers/InterviewDrawer').then(m=>({default:m.InterviewDrawer})))
const DailyBriefingModal=lazy(()=>import('@/components/briefing/DailyBriefingModal').then(m=>({default:m.DailyBriefingModal})))
const CommandPaletteModal=lazy(()=>import('@/components/modals/CommandPaletteModal').then(m=>({default:m.CommandPaletteModal})))
const ExportPreviewModal=lazy(()=>import('@/components/modals/ExportPreviewModal').then(m=>({default:m.ExportPreviewModal})))
const HelpGlossaryModal=lazy(()=>import('@/components/modals/HelpGlossaryModal').then(m=>({default:m.HelpGlossaryModal})))
const QuickCaptureModal=lazy(()=>import('@/components/modals/QuickCaptureModal').then(m=>({default:m.QuickCaptureModal})))
import type { Platform } from '@/contracts/glassnews'
import { markAllTopicChangesRead, markSingleChangeRead } from '@/lib/workspace-actions'
import { updateWorkspace } from '@/lib/workspace-store'
import type { DesktopWorkspace } from '../hooks/useDesktopWorkspace'
import { PersistenceAlert } from './WorkspaceRecoveryView'
import { useI18n } from '@/i18n/useI18n'
import { useDeepLinkRouting } from '../hooks/useDeepLinkRouting'

export function WorkspaceModals({
  settings,
  persistence,
  view,
  setAiDeskTab, setBackendDebates,setWatchTab,setReadingTarget,setDomainFilter,savedArticles,
  topicEditor,
  customTopics,
  rightRailCollapsed,
  focusMode,
  setSettingsOpen,
  setSettingsSection,
  openSourcesSettings,
  setSelectedClusterId,
  setDrawer,
  setCommandPaletteOpen,
  setQuickCaptureOpen,
  setExportOpen,
  setHelpOpen,
  briefingOpen,
  setBriefingOpen,
  alerts,
  dismissAlert,
  clearAlerts,
  syncAllSources,
  ensureBackendCluster,
  handleSwitchNetworkMode,
  visibleSnapshots,
  visibleChanges,
  effectiveClusters,
  keywordFiltered,
  customTopicIndex,
  filteredClusters,
  activeCluster,
  activeDebate,
  resolveEffectiveCluster,
  captureShortcutLabel,
  drawerPresence,
  commandPalettePresence,
  capturePresence,
  exportPresence,
  helpPresence,
  activeDrawerPayload,
  toggleFocusMode,
  navigateView,
  openAiDeskDebate,
  openChannelsAt,
  toggleWorkspaceRightRail,
  closeTopicEditor,
  saveCustomTopic,
  handleSelectPaperTheme,
  translationEngineReady,
  openTranslationSettings,
  handleCaptureSubmit,
  activeClusterHasBilingual,
  swarmDigest,
  swarmRunner,
}: Pick<DesktopWorkspace,
  | 'settings'
  | 'persistence'
  | 'view'
  | 'setAiDeskTab' | 'setBackendDebates' | 'setWatchTab' | 'setReadingTarget' | 'setDomainFilter' | 'savedArticles'
  | 'topicEditor'
  | 'customTopics'
  | 'rightRailCollapsed'
  | 'focusMode'
  | 'setSettingsOpen'
  | 'setSettingsSection'
  | 'openSourcesSettings'
  | 'setSelectedClusterId'
  | 'setDrawer'
  | 'setCommandPaletteOpen'
  | 'setQuickCaptureOpen'
  | 'setExportOpen'
  | 'setHelpOpen'
  | 'briefingOpen'
  | 'setBriefingOpen'
  | 'alerts'
  | 'dismissAlert'
  | 'clearAlerts'
  | 'syncAllSources'
  | 'ensureBackendCluster'
  | 'handleSwitchNetworkMode'
  | 'visibleSnapshots'
  | 'visibleChanges'
  | 'effectiveClusters'
  | 'keywordFiltered'
  | 'customTopicIndex'
  | 'filteredClusters'
  | 'activeCluster'
  | 'activeDebate'
  | 'resolveEffectiveCluster'
  | 'captureShortcutLabel'
  | 'drawerPresence'
  | 'commandPalettePresence'
  | 'capturePresence'
  | 'exportPresence'
  | 'helpPresence'
  | 'activeDrawerPayload'
  | 'toggleFocusMode'
  | 'navigateView'
  | 'openAiDeskDebate'
  | 'openChannelsAt'
  | 'toggleWorkspaceRightRail'
  | 'closeTopicEditor'
  | 'saveCustomTopic'
  | 'handleSelectPaperTheme'
  | 'translationEngineReady'
  | 'openTranslationSettings'
  | 'handleCaptureSubmit'
  | 'activeClusterHasBilingual'
  | 'swarmDigest'
  | 'swarmRunner'
>) {
  const { t } = useI18n()
  useDeepLinkRouting({
    navigateView,
    openChannelsAt,
    setSelectedClusterId,
    setDomainFilter,
    setWatchTab,
    setQuickCaptureOpen,
    setCommandPaletteOpen,
  })
  
  return (
        <ErrorBoundary scope={t('common.floatingWindow')} layout="overlay">
          <Suspense fallback={null}>
          {topicEditor && <CustomTopicPopover rule={topicEditor.rule} currentScope={topicEditor.scope}
            index={customTopicIndex} atLimit={customTopics.length >= 30}
            onOpenChange={(open) => { if (!open) closeTopicEditor() }} onSave={saveCustomTopic} />}
          {!persistence.recovery && (
            <PersistenceAlert workspaceError={persistence.status === 'error' ? persistence.error ?? t('common.localSaveFailed') : undefined} />
          )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'contrast' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <ContrastDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                settings={settings}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
                onDebate={openAiDeskDebate}
                onSwarm={(clusterId) => {
                  setSelectedClusterId(clusterId)
                  setDrawer(null)
                  setAiDeskTab('swarm')
                  navigateView('ai_desk')
                }}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
              />
            )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'changelog' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <ChangeLogDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                changes={visibleChanges}
                snapshots={visibleSnapshots}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
                onMarkRead={(changeId) =>
                  updateWorkspace((current) => markSingleChangeRead(current, changeId))
                }
                onMarkAllRead={() =>
                  updateWorkspace((current) =>
                    markAllTopicChangesRead(current, activeDrawerPayload.clusterId),
                  )
                }
              />
            )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'interview' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <InterviewDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                cohort={activeDrawerPayload.cohort}
                stepHour={activeDrawerPayload.stepHour}
                activeVariables={activeDrawerPayload.activeVariables}
                runId={activeDrawerPayload.runId}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
              />
            )}

          {commandPalettePresence.mounted && (
            <CommandPaletteModal
              clusters={filteredClusters.length > 0 ? filteredClusters : keywordFiltered.visible}
              activeClusterId={activeCluster?.id ?? ''}
              view={view}
              paperTheme={resolveEffectivePaperTheme(settings)}
              focusMode={focusMode}
              rightRailCollapsed={rightRailCollapsed}
              canOpenContrast={activeClusterHasBilingual}
              networkMode={settings.sources.networkMode}
              exiting={commandPalettePresence.exiting}
              onSelectReading={async (tab,id,url)=>{
                try{
                  if(tab==='saved'&&!savedArticles.some(a=>a.url===id)) return showToast(t('common.collectionRemoved'))
                  const highlight=tab==='highlights' ? (await getPlatformAdapter().highlights.list({articleUrl:url,limit:500})).find(h=>h.id===id) : undefined
                  if(tab==='highlights'&&!highlight) return showToast(t('common.thisCommentCannotBeFound'))
                  setReadingTarget({id,highlight})
                  setWatchTab(tab)
                  navigateView('watchlist')
                }catch{showToast(t('common.unableToReadFavoritesAnd'))}
              }}
              onSelectDebate={async id=>{
                try{
                  const run=await getPlatformAdapter().backend.getDebateRun(id)
                  const session=run && debateSessionFromRun(run)
                  if(!session || !run) return showToast(t('common.researchAndJudgmentRecordsAre'))
                  if(!keywordFiltered.visible.some(c=>c.id===run.topicId)) return showToast(t('common.theTopicIsNotVisible'))
                  setDomainFilter('all')
                  setSelectedClusterId(run.topicId)
                  setBackendDebates(prev=>({...prev,[run.topicId]:session}))
                  setAiDeskTab('debate')
                  navigateView('ai_desk')
                }catch{showToast(t('common.failedToReadJudgmentRecord'))}
              }}
              onSelectCluster={async id=>{
                if(!keywordFiltered.visible.some(c=>c.id===id)){
                  const status=await ensureBackendCluster(id)
                  if(status==='missing') return showToast(t('common.topicHasBeenCleared'))
                  if(status==='filtered') return showToast(t('common.topicsHaveBeenFiltered'))
                }
                setDomainFilter('all')
                setSelectedClusterId(id)
              }}
              onSelectSource={(hit) => {
                if (hit.platform) {
                  openChannelsAt(hit.platform, hit.url, hit.sourceLabel)
                } else if (hit.topicId) {
                  setSelectedClusterId(hit.topicId)
                  navigateView('realtime')
                }
              }}
              onSelectView={navigateView}
              onSelectPaperTheme={handleSelectPaperTheme}
              onSyncAll={() => void syncAllSources()}
              onToggleNetworkMode={() =>
                handleSwitchNetworkMode(
                  settings.sources.networkMode === 'global' ? 'cn-direct' : 'global',
                )
              }
              onToggleFocusMode={toggleFocusMode}
              onToggleRightRail={toggleWorkspaceRightRail}
              onOpenContrast={() => {
                if (activeCluster) {
                  setDrawer({ kind: 'contrast', clusterId: activeCluster.id })
                }
              }}
              onOpenBriefing={() => setBriefingOpen(true)}
              onOpenCapture={() => setQuickCaptureOpen(true)}
              onOpenExport={() => {
                if (activeCluster) setExportOpen(true)
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenSettingsSection={(section) => {
                if (section === 'sources') openSourcesSettings()
                else {
                  setSettingsSection(section)
                  setSettingsOpen(true)
                }
              }}
              onSelectDossier={() => {
                setWatchTab('dossiers')
                navigateView('watchlist')
              }}
              onOpenHelp={() => setHelpOpen(true)}
              onClose={() => setCommandPaletteOpen(false)}
            />
          )}

          {capturePresence.mounted && (
            <QuickCaptureModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={resolveEffectivePaperTheme(settings)}
              targetLang={settings.translation.targetLang}
              translationEngineReady={translationEngineReady}
              clusters={effectiveClusters}
              defaultClusterId={activeCluster?.id ?? ''}
              exiting={capturePresence.exiting}
              onClose={() => setQuickCaptureOpen(false)}
              onSubmit={(payload) => handleCaptureSubmit(payload, undefined, { suppressToast: true })}
            />
          )}

          {exportPresence.mounted && activeCluster && (
            <Suspense fallback={<p role="status">{t('common.loading')}</p>}><ExportPreviewModal
              cluster={activeCluster}
              debate={activeDebate}
              settings={settings}
              exportSettings={settings.export}
              paperTheme={resolveEffectivePaperTheme(settings)}
              exiting={exportPresence.exiting}
              swarmDigest={swarmDigest}
              onClose={() => setExportOpen(false)}
              onToast={showToast}
            /></Suspense>
          )}

          {helpPresence.mounted && (
            <HelpGlossaryModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={resolveEffectivePaperTheme(settings)}
              exiting={helpPresence.exiting}
              onClose={() => setHelpOpen(false)}
            />
          )}

          {briefingOpen && (
            <DailyBriefingModal
              settings={settings}
              alerts={alerts}
              onDismissAlert={dismissAlert}
              onClearAlerts={clearAlerts}
              onJumpTopic={(topicId) => {
                setSelectedClusterId(topicId)
                navigateView('realtime')
              }}
              onJumpAlert={(alert) => {
                if (alert.targetView === 'briefing') return
                if (alert.targetView === 'watchlist') {
                  if (alert.targetId) setSelectedClusterId(alert.targetId)
                  navigateView('watchlist')
                } else if (alert.targetView === 'github') {
                  navigateView('github')
                } else if (alert.targetView === 'channels') {
                  if (alert.targetUrl) {
                    openChannelsAt(
                      alert.targetPlatform as Platform | undefined,
                      alert.targetUrl,
                      alert.targetSourceLabel,
                    )
                  } else {
                    navigateView('channels')
                  }
                } else if (alert.targetId) {
                  setSelectedClusterId(alert.targetId)
                  navigateView('realtime')
                }
              }}
              onToast={showToast}
              onClose={() => setBriefingOpen(false)}
            />
          )}

          </Suspense>

          <ToastViewport />
        </ErrorBoundary>
  )
}
