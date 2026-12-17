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
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'
import { translate, type I18nKey, type TranslateVars, type UiLocale } from '@/i18n'
import { cn } from '@/lib/utils'
import { applyMobileAppearanceToDocument, getMobileRuntimeKind } from './bootstrap-platform'
import { registerMobileBackButton } from './native/device-bridge'
import {
  createMobileRepository,
  DEFAULT_MOBILE_SETTINGS,
  type MobileBookmarkRow,
  type MobileRepository,
  type MobileSettings,
  type MobileSourceRow,
  type MobileTopicRow,
  type MobileTopicTrackingRow,
} from './storage'
import { syncMobileAll, type MobileSyncProgress } from './engine'

export type MobileTabId = 'hot' | 'channels' | 'library' | 'settings'

export type MobileStackRoute =
  | { kind: 'topic'; topicId: string }
  | { kind: 'channel'; channelId: string; title: string }
  | { kind: 'reader'; url: string; title: string; topicId?: string | null }
  | { kind: 'directory' }

const SUPPORTED_LOCALES: UiLocale[] = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']

export default function MobileApp() {
  const repoRef = useRef<MobileRepository | null>(null)
  const [driverName, setDriverName] = useState<string>('loading')
  const [settings, setSettings] = useState<MobileSettings>(DEFAULT_MOBILE_SETTINGS)
  const [activeTab, setActiveTab] = useState<MobileTabId>('hot')
  const [routeStack, setRouteStack] = useState<MobileStackRoute[]>([])
  const [topics, setTopics] = useState<MobileTopicRow[]>([])
  const [sources, setSources] = useState<MobileSourceRow[]>([])
  const [bookmarks, setBookmarks] = useState<MobileBookmarkRow[]>([])
  const [trackings, setTrackings] = useState<MobileTopicTrackingRow[]>([])
  const [syncing, setSyncing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<MobileSyncProgress | null>(null)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [showScrollTop, setShowScrollTop] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const t = useCallback(
    (key: I18nKey, vars?: TranslateVars) => translate(settings.locale, key, vars),
    [settings.locale],
  )

  const showToast = useCallback((message: string) => {
    setToast(message)
  }, [])

  const loadSnapshot = useCallback(async (repo: MobileRepository) => {
    const [loadedSettings, loadedTopics, loadedSources, loadedBookmarks, loadedTrackings] =
      await Promise.all([
        repo.getSettings(),
        repo.listTopics(),
        repo.listSources({ limit: 200 }),
        repo.listBookmarks(),
        repo.listTopicTrackings(),
      ])
    setSettings(loadedSettings)
    setTopics(loadedTopics)
    setSources(loadedSources)
    setBookmarks(loadedBookmarks)
    setTrackings(loadedTrackings)
    applyMobileAppearanceToDocument(loadedSettings)
  }, [])

  useEffect(() => {
    let active = true
    void createMobileRepository().then(async (repo) => {
      if (!active) return
      repoRef.current = repo
      setDriverName(repo.driverName)
      await loadSnapshot(repo)
    })
    return () => {
      active = false
    }
  }, [loadSnapshot])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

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

  useEffect(() => {
    return registerMobileBackButton(handleBack, () => {
      showToast(t('mobile.nav.exitHint'))
    })
  }, [handleBack, showToast, t])

  const updateSettings = useCallback(async (patch: Partial<MobileSettings>) => {
    const repo = repoRef.current
    if (!repo) return
    const next = await repo.saveSettings(patch)
    setSettings(next)
    applyMobileAppearanceToDocument(next)
  }, [])

  const handleRefresh = useCallback(async () => {
    const repo = repoRef.current
    if (!repo || syncing) return
    setSyncing(true)
    setSyncProgress({ completed: 0, total: 1, currentLabel: '' })
    try {
      const result = await syncMobileAll(repo, {
        onProgress: (p) => setSyncProgress(p),
      })
      await loadSnapshot(repo)
      if (result.failedTasks > 0 && result.succeededTasks === 0) {
        showToast(t('mobile.sync.partialError', { failed: result.failedTasks }))
      } else {
        showToast(
          t('mobile.sync.syncedSummary', {
            sources: result.sourceCount,
            topics: result.topicCount,
          }),
        )
      }
    } catch {
      showToast(t('mobile.sync.partialError', { failed: 1 }))
    } finally {
      setSyncing(false)
      setSyncProgress(null)
    }
  }, [loadSnapshot, showToast, syncing, t])

  const activeRoute = routeStack[routeStack.length - 1] ?? null

  const tabItems = useMemo(
    () => [
      { id: 'hot' as const, label: t('mobile.nav.hot'), icon: Flame },
      { id: 'channels' as const, label: t('mobile.nav.channels'), icon: Compass },
      { id: 'library' as const, label: t('mobile.nav.library'), icon: Bookmark },
      { id: 'settings' as const, label: t('mobile.nav.settings'), icon: Settings },
    ],
    [t],
  )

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
                aria-label={t('mobile.nav.back')}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : null}
            <div className="min-w-0">
              <h1 className="gn-mobile-masthead-title truncate text-xl font-semibold">
                {activeRoute ? t('mobile.topic.detailTitle') : t('mobile.appName')}
              </h1>
              <span className="text-xs text-[var(--muted)]">
                {settings.networkMode === 'cn-direct'
                  ? t('mobile.mode.cnDirect')
                  : t('mobile.mode.global')}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleRefresh()}
            className="gn-mobile-touch gn-mobile-capsule font-medium disabled:opacity-60"
            aria-label={t('mobile.sync.refresh')}
          >
            <RefreshCw className={cn('h-4 w-4', syncing && 'animate-spin')} />
            <span>
              {syncing && syncProgress
                ? t('mobile.sync.syncing', {
                    completed: syncProgress.completed,
                    total: syncProgress.total,
                  })
                : t('mobile.sync.refresh')}
            </span>
          </button>
        </div>

        {!isOnline ? (
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 py-1.5 text-xs text-[var(--muted)]">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>{t('mobile.sync.offline')}</span>
          </div>
        ) : null}
      </header>

      <main className="gn-mobile-main flex-1 px-4 pt-4">
        {activeTab === 'hot' ? (
          <section className="space-y-3" aria-label={t('mobile.nav.hot')}>
            {topics.length === 0 ? (
              <div className="gn-mobile-card p-6 text-center">
                <p className="font-medium text-[var(--ink)]">{t('mobile.sync.emptyTitle')}</p>
                <p className="mt-1 text-sm text-[var(--muted)]">{t('mobile.sync.emptyDesc')}</p>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  className="gn-mobile-touch mt-4 rounded-full border border-[var(--rule-strong)] px-5 text-sm font-medium"
                >
                  {t('mobile.sync.refresh')}
                </button>
              </div>
            ) : (
              topics.slice(0, 30).map((topic) => (
                <article
                  key={topic.id}
                  className="gn-mobile-card p-4"
                >
                  <button
                    type="button"
                    onClick={() => setRouteStack((prev) => [...prev, { kind: 'topic', topicId: topic.id }])}
                    className="w-full text-left"
                  >
                    <h2 className="gn-mobile-masthead-title text-base font-semibold leading-snug">
                      {topic.headline}
                    </h2>
                    {topic.neutral_summary ? (
                      <p className="mt-1.5 line-clamp-2 text-sm text-[var(--muted)]">
                        {topic.neutral_summary}
                      </p>
                    ) : null}
                  </button>
                </article>
              ))
            )}
          </section>
        ) : null}

        {activeTab === 'channels' ? (
          <section className="gn-mobile-card p-4" aria-label={t('mobile.nav.channels')}>
            <h2 className="gn-mobile-masthead-title text-lg font-semibold">
              {t('mobile.channels.title')}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {t('mobile.channels.itemsCount', { count: sources.length })}
            </p>
          </section>
        ) : null}

        {activeTab === 'library' ? (
          <section className="gn-mobile-card space-y-2 p-4" aria-label={t('mobile.nav.library')}>
            <h2 className="gn-mobile-masthead-title text-lg font-semibold">
              {t('mobile.library.title')}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {t('mobile.library.bookmarks', { count: bookmarks.length })} ·{' '}
              {t('mobile.library.trackings', { count: trackings.length })}
            </p>
          </section>
        ) : null}

        {activeTab === 'settings' ? (
          <section className="space-y-4" aria-label={t('mobile.nav.settings')}>
            <div className="gn-mobile-card space-y-3 p-4">
              <h2 className="text-sm font-semibold">{t('mobile.settings.paperTheme')}</h2>
              <div className="flex flex-wrap gap-2">
                {PAPER_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => void updateSettings({ paperTheme: theme.id as PaperThemeId })}
                    className={cn(
                      'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                      settings.paperTheme === theme.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                  >
                    {theme.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="gn-mobile-card space-y-3 p-4">
              <h2 className="text-sm font-semibold">{t('mobile.settings.language')}</h2>
              <div className="flex flex-wrap gap-2">
                {SUPPORTED_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => void updateSettings({ locale: loc })}
                    className={cn(
                      'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                      settings.locale === loc
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                  >
                    {loc}
                  </button>
                ))}
              </div>
              <p className="text-xs text-[var(--muted)]">
                {t('mobile.settings.runtimeInfo', {
                  runtime: getMobileRuntimeKind(),
                  driver: driverName,
                })}
              </p>
            </div>
          </section>
        ) : null}
      </main>

      {showScrollTop ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="gn-mobile-scroll-top"
          aria-label={t('mobile.nav.scrollToTop')}
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      ) : null}

      {toast ? (
        <div role="status" aria-live="polite" className="gn-mobile-toast">
          {toast}
        </div>
      ) : null}

      <nav className="gn-mobile-tabbar" aria-label={t('mobile.appName')}>
        <div className="grid grid-cols-4">
          {tabItems.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id && !activeRoute
            return (
              <button
                key={tab.id}
                type="button"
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
