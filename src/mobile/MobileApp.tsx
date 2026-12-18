import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Compass,
  Flame,
  RefreshCw,
  Settings,
  WifiOff,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { registerMobileBackButton } from './native/device-bridge'
import { useMobileWorkspace } from './hooks/useMobileWorkspace'
import { MobileMainRouter } from './views/MobileMainRouter'

export type MobileTabId = 'hot' | 'channels' | 'library' | 'settings'

export type MobileStackRoute =
  | { kind: 'topic'; topicId: string }
  | { kind: 'channel'; channelId: string; title: string }
  | { kind: 'reader'; url: string; title: string; topicId?: string | null }
  | { kind: 'directory' }
  | { kind: 'diagnostics' }

export default function MobileApp() {
  const ws = useMobileWorkspace()
  const [activeTab, setActiveTab] = useState<MobileTabId>('hot')
  const [routeStack, setRouteStack] = useState<MobileStackRoute[]>([])
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [showScrollTop, setShowScrollTop] = useState(false)

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    const onScroll = () => setShowScrollTop(window.scrollY > 360)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  const pushRoute = useCallback((route: MobileStackRoute) => {
    setRouteStack((prev) => [...prev, route])
    window.scrollTo({ top: 0 })
  }, [])

  const handleBack = useCallback((): boolean => {
    if (routeStack.length > 0) {
      setRouteStack((prev) => prev.slice(0, -1))
      return true
    }
    if (activeTab !== 'hot') {
      setActiveTab('hot')
      return true
    }
    return false
  }, [routeStack.length, activeTab])

  const backHandlerRef = useRef(handleBack)
  backHandlerRef.current = handleBack
  const exitHintRef = useRef(() => ws.showToast(ws.t('mobile.nav.exitHint')))
  exitHintRef.current = () => ws.showToast(ws.t('mobile.nav.exitHint'))

  useEffect(() => {
    return registerMobileBackButton(
      () => backHandlerRef.current(),
      () => exitHintRef.current(),
    )
  }, [])

  const activeRoute = routeStack[routeStack.length - 1] ?? null

  const headerTitle = useMemo(() => {
    if (!activeRoute) return ws.t('mobile.appName')
    if (activeRoute.kind === 'topic') return ws.t('mobile.topic.detailTitle')
    if (activeRoute.kind === 'channel') return activeRoute.title
    if (activeRoute.kind === 'reader') return ws.t('mobile.reader.title')
    if (activeRoute.kind === 'directory') return ws.t('mobile.channels.directory')
    return ws.t('mobile.settings.diagnosticsSection')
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

  const handleTogglePack = (packId: string, requiresGlobal: boolean) => {
    const exists = ws.settings.enabledSourcePacks.includes(packId)
    const next = exists
      ? ws.settings.enabledSourcePacks.filter((id) => id !== packId)
      : [...ws.settings.enabledSourcePacks, packId]
    void ws.updateSettings({ enabledSourcePacks: next })
    if (!exists) {
      ws.showToast(
        requiresGlobal && ws.settings.networkMode !== 'global'
          ? ws.t('mobile.channels.packGlobalNeedHint')
          : ws.t('mobile.channels.packEnabledHint'),
      )
    }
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

      <main className="gn-mobile-main flex-1 px-4 pt-4">
        <MobileMainRouter
          ws={ws}
          activeTab={activeTab}
          activeRoute={activeRoute}
          onPushRoute={pushRoute}
          onTogglePack={handleTogglePack}
        />
      </main>

      {showScrollTop ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="gn-mobile-scroll-top"
          aria-label={ws.t('mobile.nav.scrollToTop')}
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      ) : null}

      {ws.toast ? (
        <div role="status" aria-live="polite" className="gn-mobile-toast">
          {ws.toast}
        </div>
      ) : null}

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
