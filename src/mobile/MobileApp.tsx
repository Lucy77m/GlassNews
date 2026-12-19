import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { registerMobileBackButton, triggerMobileHaptic } from './native/device-bridge'
import type { MobileShortcutActionId } from './native/app-shortcut-bridge'
import { useMobileAudio } from './hooks/useMobileAudio'
import { useMobileScrollMemory } from './hooks/useMobileScrollMemory'
import { useMobileShortcuts } from './hooks/useMobileShortcuts'
import { useMobileSharedTarget } from './hooks/useMobileSharedTarget'
import { useMobileWidgetTopic } from './hooks/useMobileWidgetTopic'
import { useMobileWorkspace } from './hooks/useMobileWorkspace'
import { MobileAudioDock } from './views/MobileAudioDock'
import { MobileAdaptiveShell } from './views/MobileAdaptiveShell'
import { MobileOnboardingModal } from './views/MobileOnboardingModal'
import { dismissTopMobileDialog } from './views/MobileModalDialog'
import { viewScrollKey } from './views/view-scroll-key'
import { MobileMainRouter } from './views/MobileMainRouter'
import { MobileAppHeader } from './views/MobileAppHeader'
import { MobileScrollTopButton } from './views/MobileScrollTopButton'
import { MobileTabBar } from './views/MobileTabBar'

export type MobileTabId = 'hot' | 'channels' | 'library' | 'settings'

export type MobileStackRoute =
  | { kind: 'topic'; topicId: string }
  | { kind: 'channel'; channelId: string; title: string }
  | { kind: 'reader'; url: string; title: string; topicId?: string | null }
  | { kind: 'directory' }
  | { kind: 'diagnostics' }
  | { kind: 'rumor-desk' }
  | { kind: 'copilot' }
  | { kind: 'dossier'; dossierId: string }
  | { kind: 'briefing' }
  | { kind: 'search' }
  | { kind: 'smart-channels' }
  | { kind: 'rules' }
  | { kind: 'about' }
  | { kind: 'privacy' }

export default function MobileApp() {
  const ws = useMobileWorkspace()
  const audio = useMobileAudio(ws.repo)
  const [activeTab, setActiveTab] = useState<MobileTabId>('hot')
  const [routeStack, setRouteStack] = useState<MobileStackRoute[]>([])
  const currentKey = viewScrollKey(activeTab, routeStack)
  const scroll = useMobileScrollMemory(currentKey)
  const scrollRef = useRef(scroll)
  useEffect(() => {
    scrollRef.current = scroll
  }, [scroll])

  const pushRoute = useCallback((route: MobileStackRoute) => {
    scrollRef.current.rememberScroll()
    scrollRef.current.clearScrollReturn()
    setRouteStack((prev) => [...prev, route])
  }, [])

  const openSharedTarget = useCallback(
    (url: string, title?: string) => {
      pushRoute({ kind: 'reader', url, title: title || url, topicId: null })
      ws.showToast(ws.t('mobile.a2.shareOpened'))
    },
    [pushRoute, ws],
  )
  useMobileSharedTarget(openSharedTarget)

  const popRoute = useCallback(() => {
    scrollRef.current.clearScrollReturn()
    setRouteStack((prev) => prev.slice(0, -1))
  }, [])

  const handleBack = useCallback((): boolean => {
    if (dismissTopMobileDialog()) return true
    scrollRef.current.clearScrollReturn()
    if (routeStack.length > 0) {
      setRouteStack((prev) => prev.slice(0, -1))
      return true
    }
    if (activeTab !== 'hot') {
      scrollRef.current.rememberScroll()
      setActiveTab('hot')
      return true
    }
    return false
  }, [routeStack.length, activeTab])

  const backHandlerRef = useRef(handleBack)
  const exitHintRef = useRef(() => ws.showToast(ws.t('mobile.nav.exitHint')))
  useEffect(() => {
    backHandlerRef.current = handleBack
    exitHintRef.current = () => ws.showToast(ws.t('mobile.nav.exitHint'))
  }, [handleBack, ws])
  useEffect(() => {
    return registerMobileBackButton(
      () => backHandlerRef.current(),
      () => exitHintRef.current(),
    )
  }, [])

  const handleShortcutAction = useCallback(
    (action: MobileShortcutActionId) => {
      setRouteStack([])
      const openTab = (tab: MobileTabId) => setActiveTab(tab)
      const toast = (key: Parameters<typeof ws.t>[0]) => ws.showToast(ws.t(key))
      if (action === 'front-page') { openTab('hot'); toast('mobile.a3.shortcut.frontPage') }
      else if (action === 'library') { openTab('library'); toast('mobile.a3.shortcut.library') }
      else if (action === 'rumor-desk') { openTab('hot'); pushRoute({ kind: 'rumor-desk' }); toast('mobile.a3.shortcut.rumorDesk') }
      else { pushRoute({ kind: 'search' }); toast('mobile.a3.shortcut.search') }
    },
    [pushRoute, ws],
  )
  useMobileShortcuts(handleShortcutAction)

  const handleWidgetTopic = useCallback((topicId: string) => {
    setActiveTab('hot')
    setRouteStack([{ kind: 'topic', topicId }])
  }, [])
  useMobileWidgetTopic(handleWidgetTopic)

  const activeRoute = routeStack[routeStack.length - 1] ?? null
  const hasAudioBar = audio.state.mode !== 'idle'

  const headerTitle = useMemo(() => {
    if (!activeRoute) return ws.t('mobile.appName')
    switch (activeRoute.kind) {
      case 'topic': return ws.t('mobile.topic.detailTitle')
      case 'channel': return activeRoute.title
      case 'reader': return ws.t('mobile.reader.title')
      case 'directory': return ws.t('mobile.channels.directory')
      case 'rumor-desk': return ws.t('mobile.a3.rumorDesk.title')
      case 'copilot': return ws.t('mobile.a3.copilot.title')
      case 'dossier': return ws.t('mobile.a3.dossier.title')
      case 'briefing': return ws.t('mobile.a3.briefing.title')
      case 'search': return ws.t('mobile.a3.search.title')
      case 'smart-channels': return ws.t('mobile.a4.smartChannels.title')
      case 'rules': return ws.t('mobile.a4.rules.title')
      case 'about': return ws.t('mobile.a5.info.aboutTitle')
      case 'privacy': return ws.t('mobile.a5.info.privacyTitle')
      default: return ws.t('mobile.settings.diagnosticsSection')
    }
  }, [activeRoute, ws])

  const handleSelectTab = useCallback(
    (tab: MobileTabId) => {
      void triggerMobileHaptic('selection', ws.settings.hapticsEnabled)
      scrollRef.current.rememberScroll()
      scrollRef.current.clearScrollReturn()
      setRouteStack([])
      setActiveTab(tab)
    },
    [ws.settings.hapticsEnabled],
  )

  const routerProps = {
    ws,
    audio,
    activeTab,
    onPushRoute: pushRoute,
    onPopRoute: popRoute,
    onTogglePack: (packId: string, requiresGlobal: boolean) =>
      void ws.actions.toggleSourcePack(packId, requiresGlobal),
  }

  if (ws.driverName === 'error') {
    return (
      <main className="gn-mobile-shell flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p role="alert">{ws.t('mobile.storage.openError')}</p>
        <button type="button" className="min-h-11 px-4 underline" onClick={ws.retryStorage}>
          {ws.t('mobile.storage.retry')}
        </button>
      </main>
    )
  }

  return (
    <div className="gn-mobile-shell flex flex-col">
      <MobileAppHeader
        title={headerTitle}
        modeLabel={ws.settings.networkMode === 'cn-direct' ? ws.t('mobile.mode.cnDirect') : ws.t('mobile.mode.global')}
        offlineLabel={ws.t(ws.sources.length > 0 ? 'mobile.sync.offline' : 'mobile.sync.offlineEmpty')}
        refreshLabel={
          ws.syncing && ws.syncProgress
            ? ws.t('mobile.sync.syncing', {
                completed: ws.syncProgress.completed,
                total: ws.syncProgress.total,
              })
            : ws.t('mobile.sync.refresh')
        }
        syncing={ws.syncing}
        showBack={Boolean(activeRoute)}
        backLabel={ws.t('mobile.nav.back')}
        searchLabel={ws.t('mobile.a3.search.title')}
        isOnline={ws.networkInfo.connected}
        onBack={handleBack}
        onRefresh={() => void ws.handleRefresh()}
        onOpenSearch={() => pushRoute({ kind: 'search' })}
      />

      <main className={cn('gn-mobile-main flex-1 px-4 pt-4', hasAudioBar && 'gn-mobile-main-with-audio')}>
        {ws.driverName === 'memory' ? (
          <p role="status" className="mb-3 text-sm">{ws.t('mobile.storage.memoryWarning')}</p>
        ) : null}
        <MobileAdaptiveShell
          listLabel={ws.t(`mobile.nav.${activeTab}`)}
          detailLabel={ws.t('common.details')}
          list={<MobileMainRouter {...routerProps} activeRoute={null} />}
          detail={
            activeRoute ? <MobileMainRouter {...routerProps} activeRoute={activeRoute} /> : null
          }
          placeholder={
            <div className="pt-16 text-center text-sm text-[var(--muted)]">
              {ws.t('mobile.a3.frontPage.title')}
            </div>
          }
        />
      </main>

      <MobileScrollTopButton
        visible={scroll.showScrollTop || scroll.scrollReturnY !== null}
        returning={scroll.scrollReturnY !== null}
        hasAudioBar={hasAudioBar}
        t={ws.t}
        onClick={scroll.handleScrollTopOrReturn}
      />

      {ws.toast ? (
        <div role="status" aria-live="polite" className="gn-mobile-toast">
          {ws.toast}
        </div>
      ) : null}

      <MobileAudioDock
        repo={ws.repo}
        audio={audio}
        t={ws.t}
        onOpenArticle={(url, title) => pushRoute({ kind: 'reader', url, title, topicId: null })}
        onShowToast={ws.showToast}
      />

      <MobileTabBar
        activeTab={activeTab}
        hasActiveRoute={Boolean(activeRoute)}
        t={ws.t}
        onSelectTab={handleSelectTab}
      />

      {ws.repo && !ws.settings.onboardingCompleted ? (
        <MobileOnboardingModal settings={ws.settings} t={ws.t} onUpdateSettings={ws.updateSettings} />
      ) : null}
    </div>
  )
}
