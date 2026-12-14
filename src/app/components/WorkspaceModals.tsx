import { getPlatformAdapter } from '@/platform'
import { debateSessionFromRun } from '@/lib/debate-session'
import { CustomTopicPopover } from '@/components/modals/CustomTopicPopover'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { ChangeLogDrawer } from '@/components/drawers/ChangeLogDrawer'
import { ContrastDrawer } from '@/components/drawers/ContrastDrawer'
import { InterviewDrawer } from '@/components/drawers/InterviewDrawer'
import { ToastViewport } from '@/components/common/ToastViewport'
import { DailyBriefingModal } from '@/components/briefing/DailyBriefingModal'
import { showToast } from '@/lib/toast-store'
import { CommandPaletteModal } from '@/components/modals/CommandPaletteModal'
import {lazy,Suspense} from 'react'
const ExportPreviewModal=lazy(()=>import('@/components/modals/ExportPreviewModal').then(m=>({default:m.ExportPreviewModal})))
import { HelpGlossaryModal } from '@/components/modals/HelpGlossaryModal'
import { QuickCaptureModal } from '@/components/modals/QuickCaptureModal'
import type { Platform } from '@/contracts/glassnews'
import { markAllTopicChangesRead, markSingleChangeRead } from '@/lib/workspace-actions'
import { updateWorkspace } from '@/lib/workspace-store'
import type { DesktopWorkspace } from '../hooks/useDesktopWorkspace'
import { PersistenceAlert } from './WorkspaceRecoveryView'

export function WorkspaceModals({
  settings,
  persistence,
  view,
  setAiDeskTab, setBackendDebates,
  topicEditor,
  customTopics,
  rightRailCollapsed,
  focusMode,
  setSettingsOpen,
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
  | 'setAiDeskTab' | 'setBackendDebates'
  | 'topicEditor'
  | 'customTopics'
  | 'rightRailCollapsed'
  | 'focusMode'
  | 'setSettingsOpen'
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
  return (
        <ErrorBoundary scope="浮层窗口" layout="overlay">
          {topicEditor && <CustomTopicPopover rule={topicEditor.rule} currentScope={topicEditor.scope}
            index={customTopicIndex} atLimit={customTopics.length >= 30}
            onOpenChange={(open) => { if (!open) closeTopicEditor() }} onSave={saveCustomTopic} />}
          {!persistence.recovery && (
            <PersistenceAlert workspaceError={persistence.status === 'error' ? persistence.error ?? '本地保存失败' : undefined} />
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
              paperTheme={settings.appearance.paperTheme}
              focusMode={focusMode}
              rightRailCollapsed={rightRailCollapsed}
              canOpenContrast={activeClusterHasBilingual}
              networkMode={settings.sources.networkMode}
              exiting={commandPalettePresence.exiting}
              onSelectDebate={async id=>{
                try{
                  const run=await getPlatformAdapter().backend.getDebateRun(id)
                  const session=run && debateSessionFromRun(run)
                  if(!session || !run) return showToast('研判记录已不可用')
                  setSelectedClusterId(run.topicId)
                  setBackendDebates(prev=>({...prev,[run.topicId]:session}))
                  setAiDeskTab('debate')
                  navigateView('ai_desk')
                }catch{showToast('研判记录读取失败')}
              }}
              onSelectCluster={setSelectedClusterId}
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
              onOpenHelp={() => setHelpOpen(true)}
              onClose={() => setCommandPaletteOpen(false)}
            />
          )}

          {capturePresence.mounted && (
            <QuickCaptureModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={settings.appearance.paperTheme}
              targetLang={settings.translation.targetLang}
              translationEngineReady={translationEngineReady}
              clusters={effectiveClusters}
              defaultClusterId={activeCluster?.id ?? ''}
              exiting={capturePresence.exiting}
              onClose={() => setQuickCaptureOpen(false)}
              onSubmit={handleCaptureSubmit}
            />
          )}

          {exportPresence.mounted && activeCluster && (
            <Suspense fallback={<p role="status">正在加载…</p>}><ExportPreviewModal
              cluster={activeCluster}
              debate={activeDebate}
              settings={settings}
              exportSettings={settings.export}
              paperTheme={settings.appearance.paperTheme}
              exiting={exportPresence.exiting}
              swarmDigest={swarmDigest}
              onClose={() => setExportOpen(false)}
              onToast={showToast}
            /></Suspense>
          )}

          {helpPresence.mounted && (
            <HelpGlossaryModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={settings.appearance.paperTheme}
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

          <ToastViewport />
        </ErrorBoundary>
  )
}
