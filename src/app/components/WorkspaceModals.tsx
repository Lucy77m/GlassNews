import { getPlatformAdapter } from '@/platform'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { debateSessionFromRun } from '@/lib/debate-session'
import { requestPulseTopicReading } from '@/lib/pulse-view-intent'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { ConfirmDialogHost } from '@/components/common/ConfirmDialogHost'
import { EditorialContextMenu } from '@/components/common/EditorialContextMenu'
import { ToastViewport } from '@/components/common/ToastViewport'
import { showToast } from '@/lib/toast-store'
import { openRealtimeTopic } from '../open-topic'
import { TopicUnavailableDrawer } from '@/components/drawers/TopicUnavailableDrawer'
import { lazy, Suspense, useEffect, useEffectEvent } from 'react'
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
import { CATEGORY_LABELS, isCustomCategoryKey } from '@/lib/workspace-filters'
import { markAllTopicChangesRead, markSingleChangeRead } from '@/lib/workspace-actions'
import { updateWorkspace } from '@/lib/workspace-store'
import type { DesktopWorkspace } from '../hooks/useDesktopWorkspace'
import { PersistenceAlert } from './WorkspaceRecoveryView'
import { useI18n } from '@/i18n/useI18n'
import { useDeepLinkRouting } from '../hooks/useDeepLinkRouting'
import {
  requestOpenLocalDoc,
  subscribeOpenDossier,
  subscribeOpenHighlight,
  subscribeOpenLocalDoc,
  subscribeOpenTopic,
} from '@/lib/watchlist-intent'

type WorkspaceModalsProps = Pick<DesktopWorkspace,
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
  | 'briefingOpen' | 'domainFilter' | 'activeCustomTopic'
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
> & Partial<Pick<DesktopWorkspace, 'credentials' | 'openSettingsTarget'>>

export function WorkspaceModals(props: WorkspaceModalsProps) {
  const { t } = useI18n()
  useDeepLinkRouting({
    navigateView: props.navigateView,
    openChannelsAt: props.openChannelsAt,
    openTopic: (id) => void openRealtimeTopic(props, id),
    setWatchTab: props.setWatchTab,
    setQuickCaptureOpen: props.setQuickCaptureOpen,
    setCommandPaletteOpen: props.setCommandPaletteOpen,
  })
  const { setWatchTab, navigateView, setReadingTarget } = props
  useEffect(
    () =>
      subscribeOpenLocalDoc(() => {
        setWatchTab('saved')
        navigateView('watchlist')
      }),
    [setWatchTab, navigateView],
  )
  useEffect(
    () =>
      subscribeOpenDossier(() => {
        setWatchTab('dossiers')
        navigateView('watchlist')
      }),
    [setWatchTab, navigateView],
  )
  useEffect(
    () =>
      subscribeOpenHighlight(({ highlightId, articleUrl }) => {
        if (!highlightId) {
          setWatchTab('highlights')
          navigateView('watchlist')
          return
        }
        void getPlatformAdapter()
          .highlights.list({ ...(articleUrl ? { articleUrl } : {}), limit: 500 })
          .then((list) => {
            const found = list.find((h) => h.id === highlightId)
            setReadingTarget({ id: highlightId, ...(found ? { highlight: found } : {}) })
            setWatchTab('highlights')
            navigateView('watchlist')
          })
          .catch(() => {
            setWatchTab('highlights')
            navigateView('watchlist')
          })
      }),
    [setReadingTarget, setWatchTab, navigateView],
  )
  const handleOpenTopic = useEffectEvent((topicId: string) => {
    void openRealtimeTopic(props, topicId)
  })
  useEffect(() => subscribeOpenTopic(handleOpenTopic), [])

  return (
    <ErrorBoundary scope={t('common.floatingWindow')} layout="overlay">
      <Suspense fallback={null}>
        <PopoverLayer {...props} />
        <DrawerLayer {...props} />
        <PaletteLayer {...props} />
        <CaptureExportHelpLayer {...props} />
        <BriefingLayer {...props} />
      </Suspense>
      <EditorialContextMenu />
      <ConfirmDialogHost />
      <ToastViewport />
    </ErrorBoundary>
  )
}

function PopoverLayer(props: WorkspaceModalsProps) {
  const { t } = useI18n()
  return (
    <>
      {props.topicEditor && <CustomTopicPopover rule={props.topicEditor.rule} currentScope={props.topicEditor.scope}
        index={props.customTopicIndex} atLimit={props.customTopics.length >= 30}
        onOpenChange={(open) => { if (!open) props.closeTopicEditor() }} onSave={props.saveCustomTopic} />}
      {!props.persistence.recovery && (
        <PersistenceAlert workspaceError={props.persistence.status === 'error' ? props.persistence.error ?? t('common.localSaveFailed') : undefined} />
      )}
    </>
  )
}

function DrawerLayer(props: WorkspaceModalsProps) {
  const { drawerPresence, activeDrawerPayload, resolveEffectiveCluster } = props
  if (!drawerPresence.mounted || !activeDrawerPayload) return null
  const cluster = resolveEffectiveCluster(activeDrawerPayload.clusterId)
  if (!cluster) return <TopicUnavailableDrawer exiting={drawerPresence.exiting} onClose={() => props.setDrawer(null)} />
  if (activeDrawerPayload.kind === 'contrast') {
    return (
      <ContrastDrawer
        cluster={cluster}
        settings={props.settings}
        credentials={props.credentials}
        exiting={drawerPresence.exiting}
        onClose={() => props.setDrawer(null)}
        onDebate={props.openAiDeskDebate}
        onSwarm={(clusterId) => {
          props.setSelectedClusterId(clusterId)
          props.setDrawer(null)
          props.setAiDeskTab('swarm')
          props.navigateView('ai_desk')
        }}
        onOpenTranslationSettings={props.openTranslationSettings}
        onOpenModelSettings={() => {
          props.setDrawer(null)
          props.openSettingsTarget?.('model-providers')
        }}
        onToast={showToast}
      />
    )
  }
  if (activeDrawerPayload.kind === 'changelog') {
    return (
      <ChangeLogDrawer
        cluster={cluster}
        changes={props.visibleChanges}
        snapshots={props.visibleSnapshots}
        exiting={drawerPresence.exiting}
        onClose={() => props.setDrawer(null)}
        onMarkRead={(changeId) =>
          updateWorkspace((current) => markSingleChangeRead(current, changeId, undefined, props.visibleChanges))
        }
        onMarkAllRead={() =>
          updateWorkspace((current) =>
            markAllTopicChangesRead(current, activeDrawerPayload.clusterId, undefined, props.visibleChanges),
          )
        }
      />
    )
  }
  return (
    <InterviewDrawer
      cluster={cluster}
      cohort={activeDrawerPayload.cohort}
      stepHour={activeDrawerPayload.stepHour}
      activeVariables={activeDrawerPayload.activeVariables}
      runId={activeDrawerPayload.runId}
      exiting={drawerPresence.exiting}
      onClose={() => props.setDrawer(null)}
    />
  )
}

function PaletteLayer(props: WorkspaceModalsProps) {
  const { t } = useI18n()
  if (!props.commandPalettePresence.mounted) return null
  return (
    <CommandPaletteModal
      clusters={props.filteredClusters.length > 0 ? props.filteredClusters : props.keywordFiltered.visible}
      activeClusterId={props.activeCluster?.id ?? ''}
      view={props.view}
      paperTheme={resolveEffectivePaperTheme(props.settings)}
      focusMode={props.focusMode}
      rightRailCollapsed={props.rightRailCollapsed}
      canOpenContrast={props.activeClusterHasBilingual}
      networkMode={props.settings.sources.networkMode}
      exiting={props.commandPalettePresence.exiting}
      onSelectReading={async (tab,id,url)=>{
        try{
          if(tab==='saved'&&!props.savedArticles.some(a=>a.url===id)) return showToast(t('common.collectionRemoved'), 'warning')
          const highlight=tab==='highlights' ? (await getPlatformAdapter().highlights.list({articleUrl:url,limit:500})).find(h=>h.id===id) : undefined
          if(tab==='highlights'&&!highlight) return showToast(t('common.thisCommentCannotBeFound'), 'error')
          props.setReadingTarget({id,highlight})
          props.setWatchTab(tab)
          props.navigateView('watchlist')
        }catch{showToast(t('common.unableToReadFavoritesAnd'), 'error')}
      }}
      onSelectDebate={async id=>{
        try{
          const run=await getPlatformAdapter().backend.getDebateRun(id)
          const session=run && debateSessionFromRun(run)
          if(!session || !run) return showToast(t('common.researchAndJudgmentRecordsAre'), 'error')
          if(!props.keywordFiltered.visible.some(c=>c.id===run.topicId)) return showToast(t('common.theTopicIsNotVisible'), 'warning')
          props.setDomainFilter('all')
          props.setSelectedClusterId(run.topicId)
          props.setBackendDebates(prev=>({...prev,[run.topicId]:session}))
          props.setAiDeskTab('debate')
          props.navigateView('ai_desk')
        }catch{showToast(t('common.failedToReadJudgmentRecord'), 'error')}
      }}
      onSelectCluster={async id=>{
        if(!props.keywordFiltered.visible.some(c=>c.id===id)){
          const status=await props.ensureBackendCluster(id)
          if(status==='missing') return showToast(t('common.topicHasBeenCleared'), 'warning')
          if(status==='filtered') return showToast(t('common.topicsHaveBeenFiltered'), 'warning')
        }
        props.setDomainFilter('all')
        props.setSelectedClusterId(id)
        requestPulseTopicReading(id)
      }}
      onSelectSource={(hit) => {
        if (hit.platform) {
          props.openChannelsAt(hit.platform, hit.url, hit.sourceLabel)
        } else if (hit.topicId) {
          void openRealtimeTopic(props, hit.topicId)
        }
      }}
      onSelectView={props.navigateView}
      onSelectPaperTheme={props.handleSelectPaperTheme}
      onSyncAll={() => void props.syncAllSources()}
      onToggleNetworkMode={() =>
        props.handleSwitchNetworkMode(
          props.settings.sources.networkMode === 'global' ? 'cn-direct' : 'global',
        )
      }
      onToggleFocusMode={props.toggleFocusMode}
      onToggleRightRail={props.toggleWorkspaceRightRail}
      onOpenContrast={() => {
        if (props.activeCluster) {
          props.setDrawer({ kind: 'contrast', clusterId: props.activeCluster.id })
        }
      }}
      onOpenBriefing={() => props.setBriefingOpen(true)}
      onOpenCapture={() => props.setQuickCaptureOpen(true)}
      onOpenExport={() => {
        if (props.activeCluster) props.setExportOpen(true)
      }}
      onOpenSettings={() => props.setSettingsOpen(true)}
      onOpenSettingsSection={(section) => {
        if (section === 'sources') props.openSourcesSettings()
        else {
          props.setSettingsSection(section)
          props.setSettingsOpen(true)
        }
      }}
      onSelectDossier={() => {
        props.setWatchTab('dossiers')
        props.navigateView('watchlist')
      }}
      onSelectLocalDoc={(id) => {
        requestOpenLocalDoc(id)
      }}
      onOpenHelp={() => props.setHelpOpen(true)}
      onClose={() => props.setCommandPaletteOpen(false)}
    />
  )
}

function CaptureExportHelpLayer(props: WorkspaceModalsProps) {
  const { t } = useI18n()
  return (
    <>
      {props.capturePresence.mounted && (
        <QuickCaptureModal
          captureShortcutLabel={props.captureShortcutLabel}
          paperTheme={resolveEffectivePaperTheme(props.settings)}
          targetLang={props.settings.translation.targetLang}
          translationEngineReady={props.translationEngineReady}
          clusters={props.effectiveClusters}
          defaultClusterId={props.activeCluster?.id ?? ''}
          exiting={props.capturePresence.exiting}
          onClose={() => props.setQuickCaptureOpen(false)}
          onSubmit={(payload) => props.handleCaptureSubmit(payload, undefined, { suppressToast: true })}
        />
      )}
      {props.exportPresence.mounted && props.activeCluster && (
        <Suspense fallback={<p role="status">{t('common.loading')}</p>}><ExportPreviewModal
          cluster={props.activeCluster}
          debate={props.activeDebate}
          settings={props.settings}
          exportSettings={props.settings.export}
          paperTheme={resolveEffectivePaperTheme(props.settings)}
          exiting={props.exportPresence.exiting}
          swarmDigest={props.swarmDigest}
          onClose={() => props.setExportOpen(false)}
          onToast={showToast}
        /></Suspense>
      )}
      {props.helpPresence.mounted && (
        <HelpGlossaryModal
          captureShortcutLabel={props.captureShortcutLabel}
          paperTheme={resolveEffectivePaperTheme(props.settings)}
          exiting={props.helpPresence.exiting}
          onClose={() => props.setHelpOpen(false)}
        />
      )}
    </>
  )
}

function BriefingLayer(props: WorkspaceModalsProps) {
  if (!props.briefingOpen) return null
  return (
    <DailyBriefingModal
      category={props.domainFilter}
      categoryLabel={isCustomCategoryKey(props.domainFilter) ? props.activeCustomTopic?.label : CATEGORY_LABELS[props.domainFilter]}
      categoryTopicIds={isCustomCategoryKey(props.domainFilter) ? props.filteredClusters.map(topic => topic.id) : undefined}
      settings={props.settings}
      alerts={props.alerts}
      onDismissAlert={props.dismissAlert}
      onClearAlerts={props.clearAlerts}
      onJumpTopic={(topicId) => void openRealtimeTopic(props, topicId)}
      onJumpAlert={(alert) => {
        if (alert.targetView === 'briefing') return
        if (alert.targetView === 'watchlist') {
          if (alert.targetId) props.setSelectedClusterId(alert.targetId)
          props.navigateView('watchlist')
        } else if (alert.targetView === 'github') {
          props.navigateView('github')
        } else if (alert.targetView === 'channels') {
          if (alert.targetUrl) {
            props.openChannelsAt(
              alert.targetPlatform as Platform | undefined,
              alert.targetUrl,
              alert.targetSourceLabel,
            )
          } else {
            props.navigateView('channels')
          }
        } else if (alert.targetId) {
          void openRealtimeTopic(props, alert.targetId)
        }
      }}
      onToast={showToast}
      onClose={() => props.setBriefingOpen(false)}
    />
  )
}
