import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Bookmark, Compass, Flame, RefreshCw, Settings, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { registerMobileBackButton, triggerMobileHaptic } from './native/device-bridge'
import type { MobileShortcutActionId } from './native/app-shortcut-bridge'
import { useMobileAudio } from './hooks/useMobileAudio'
import { useMobileShortcuts } from './hooks/useMobileShortcuts'
import { useMobileSharedTarget } from './hooks/useMobileSharedTarget'
import { useMobileWorkspace } from './hooks/useMobileWorkspace'
import { MobileAudioMiniBar } from './views/MobileAudioMiniBar'
import { MobileAdaptiveShell } from './views/MobileAdaptiveShell'
import { viewScrollKey } from './views/view-scroll-key'
import { MobileMainRouter } from './views/MobileMainRouter'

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

export default function MobileApp() {
  const ws = useMobileWorkspace()
  const audio = useMobileAudio(ws.repo)
  const [activeTab, setActiveTab] = useState<MobileTabId>('hot')
  const [routeStack, setRouteStack] = useState<MobileStackRoute[]>([])
  const [showScrollTop, setShowScrollTop] = useState(false)
  const [scrollReturnY, setScrollReturnY] = useState<number | null>(null)
  const scrollMapRef = useRef<Map<string, number>>(new Map())
  const returnTimerRef = useRef<number | null>(null)
  const programmaticScrollUntilRef = useRef(0)

  const currentKey = viewScrollKey(activeTab, routeStack)
  const currentKeyRef = useRef(currentKey)

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY
      scrollMapRef.current.set(currentKeyRef.current, y)
      setShowScrollTop(y > 360)
      if (y > 240 && scrollReturnY !== null && Date.now() >= programmaticScrollUntilRef.current) {
        setScrollReturnY(null)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
    }
  }, [scrollReturnY])

  useEffect(() => {
    const saved = scrollMapRef.current.get(currentKey) ?? 0
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: saved })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [currentKey])

  useEffect(() => {
    return () => {
      if (returnTimerRef.current !== null) {
        window.clearTimeout(returnTimerRef.current)
      }
    }
  }, [])

  const pushRoute = useCallback((route: MobileStackRoute) => {
    scrollMapRef.current.set(currentKeyRef.current, window.scrollY)
    setScrollReturnY(null)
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

  const handleBack = useCallback((): boolean => {
    setScrollReturnY(null)
    if (routeStack.length > 0) {
      setRouteStack((prev) => prev.slice(0, -1))
      return true
    }
    if (activeTab !== 'hot') {
      scrollMapRef.current.set(currentKeyRef.current, window.scrollY)
      setActiveTab('hot')
      return true
    }
    return false
  }, [routeStack.length, activeTab])

  const backHandlerRef = useRef(handleBack)
  const exitHintRef = useRef(() => ws.showToast(ws.t('mobile.nav.exitHint')))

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

  useEffect(() => {
    currentKeyRef.current = currentKey
    backHandlerRef.current = handleBack
    exitHintRef.current = () => ws.showToast(ws.t('mobile.nav.exitHint'))
  }, [currentKey, handleBack, ws])

  useEffect(() => {
    return registerMobileBackButton(
      () => backHandlerRef.current(),
      () => exitHintRef.current(),
    )
  }, [])

  useMobileShortcuts(handleShortcutAction)

  const handleScrollTopOrReturn = () => {
    if (scrollReturnY !== null) {
      const target = scrollReturnY
      setScrollReturnY(null)
      if (returnTimerRef.current !== null) {
        window.clearTimeout(returnTimerRef.current)
        returnTimerRef.current = null
      }
      window.scrollTo({ top: target, behavior: 'smooth' })
      return
    }
    const prevY = window.scrollY
    setScrollReturnY(prevY)
    programmaticScrollUntilRef.current = Date.now() + 800
    window.scrollTo({ top: 0, behavior: 'smooth' })
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current)
    }
    returnTimerRef.current = window.setTimeout(() => {
      setScrollReturnY(null)
      returnTimerRef.current = null
    }, 6000)
  }

  const activeRoute = routeStack[routeStack.length - 1] ?? null
  const hasAudioBar = audio.state.mode !== 'idle'
  const isOnline = ws.networkInfo.connected

  const headerTitle = useMemo(() => {
    if (!activeRoute) return ws.t('mobile.appName')
    switch (activeRoute.kind) {
      case 'topic':
        return ws.t('mobile.topic.detailTitle')
      case 'channel':
        return activeRoute.title
      case 'reader':
        return ws.t('mobile.reader.title')
      case 'directory':
        return ws.t('mobile.channels.directory')
      case 'rumor-desk':
        return ws.t('mobile.a3.rumorDesk.title')
      case 'copilot':
        return ws.t('mobile.a3.copilot.title')
      case 'dossier':
        return ws.t('mobile.a3.dossier.title')
      case 'briefing':
        return ws.t('mobile.a3.briefing.title')
      case 'search':
        return ws.t('mobile.a3.reader.find')
      default:
        return ws.t('mobile.settings.diagnosticsSection')
    }
  }, [activeRoute, ws])

  const tabItems = useMemo(
    () => [
      { id: 'hot' as const, label: ws.t('mobile.nav.hot'), icon: Flame },
      { id: 'channels' as const, label: ws.t('mobile.nav.channels'), icon: Compass },
      { id: 'library' as const, label: ws.t('mobile.nav.library'), icon: Bookmark },
      { id: 'settings' as const, label: ws.t('mobile.nav.settings'), icon: Settings },
    ],
    [ws],
  )

  const routerProps = {
    ws,
    audio,
    activeTab,
    onPushRoute: pushRoute,
    onTogglePack: (packId: string, requiresGlobal: boolean) =>
      void ws.actions.toggleSourcePack(packId, requiresGlobal),
  }

  return (
    <div className="gn-mobile-shell flex flex-col">
      <header className="gn-mobile-header px-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {activeRoute ? (
              <button
                type="button"
                onClick={handleBack}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] px-2.5 text-[var(--ink)]"
                aria-label={ws.t('mobile.nav.back')}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : null}
            <div className="min-w-0">
              <h1 className="gn-mobile-masthead-title truncate text-xl font-semibold">
                {headerTitle}
              </h1>
              <span className="text-xs text-[var(--muted)]">
                {ws.settings.networkMode === 'cn-direct'
                  ? ws.t('mobile.mode.cnDirect')
                  : ws.t('mobile.mode.global')}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={ws.syncing}
            onClick={() => void ws.handleRefresh()}
            className="gn-mobile-touch gn-mobile-capsule font-medium disabled:opacity-60"
            aria-label={ws.t('mobile.sync.refresh')}
          >
            <RefreshCw className={cn('h-4 w-4', ws.syncing && 'animate-spin')} />
            <span>
              {ws.syncing && ws.syncProgress
                ? ws.t('mobile.sync.syncing', {
                    completed: ws.syncProgress.completed,
                    total: ws.syncProgress.total,
                  })
                : ws.t('mobile.sync.refresh')}
            </span>
          </button>
        </div>

        {!isOnline ? (
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 py-1.5 text-xs text-[var(--muted)]">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>{ws.t('mobile.sync.offline')}</span>
          </div>
        ) : null}
      </header>

      <main className={cn('gn-mobile-main flex-1 px-4 pt-4', hasAudioBar && 'gn-mobile-main-with-audio')}>
        <MobileAdaptiveShell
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

      {showScrollTop || scrollReturnY !== null ? (
        <button
          type="button"
          onClick={handleScrollTopOrReturn}
          className={cn(
            'gn-mobile-scroll-top',
            hasAudioBar && 'gn-mobile-scroll-top-lifted',
            scrollReturnY !== null && 'w-auto gap-1.5 px-3.5 text-xs font-medium',
          )}
          aria-label={
            scrollReturnY !== null ? ws.t('mobile.a2.scrollReturn') : ws.t('mobile.nav.scrollToTop')
          }
          data-testid={scrollReturnY !== null ? 'mobile-scroll-return' : 'mobile-scroll-top'}
        >
          {scrollReturnY !== null ? (
            <>
              <ArrowDown className="h-4 w-4" />
              <span>{ws.t('mobile.a2.scrollReturn')}</span>
            </>
          ) : (
            <ArrowUp className="h-5 w-5" />
          )}
        </button>
      ) : null}

      {ws.toast ? (
        <div role="status" aria-live="polite" className="gn-mobile-toast">
          {ws.toast}
        </div>
      ) : null}

      <MobileAudioMiniBar
        audio={audio.state}
        t={ws.t}
        onTogglePlayPause={() => void audio.togglePlayPause()}
        onSeekRelative={(d) => void audio.seekRelative(d)}
        onStepParagraph={(d) => void audio.stepParagraph(d)}
        onSetRate={(r) => void audio.setRate(r)}
        onStop={() => void audio.stop()}
        onOpenArticle={(url, title) => pushRoute({ kind: 'reader', url, title, topicId: null })}
      />

      <nav className="gn-mobile-tabbar" aria-label={ws.t('mobile.appName')}>
        <div className="grid grid-cols-4">
          {tabItems.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id && !activeRoute
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`mobile-tab-${tab.id}`}
                onClick={() => {
                  void triggerMobileHaptic('selection', ws.settings.hapticsEnabled)
                  scrollMapRef.current.set(currentKeyRef.current, window.scrollY)
                  setScrollReturnY(null)
                  setRouteStack([])
                  setActiveTab(tab.id)
                }}
                className={cn(
                  'gn-mobile-touch flex flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium',
                  active ? 'text-[var(--ink)]' : 'text-[var(--muted)]',
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
