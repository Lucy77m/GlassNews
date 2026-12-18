import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Clock,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ReadingHistoryEntry } from '@/contracts/r23'
import { formatRelativeTimeZh } from '@/lib/format'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

const SEARCH_DEBOUNCE_MS = 240

function entryToSourceItem(entry: ReadingHistoryEntry): SourceItem {
  return {
    id: `history-src-${entry.normalizedUrl}`,
    platform: (entry.platform || 'rss') as Platform,
    sourceLabel: entry.sourceLabel,
    region: 'cn',
    title: entry.title || entry.url,
    excerpt: '',
    url: entry.url,
    publishedAt: entry.firstReadAt || entry.lastReadAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

export interface ReadingHistoryPaneProps {
  settings?: SettingsV1
  savedUrlSet?: Set<string>
  webViewSuppressed?: boolean
  onToggleSaveArticle?: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
}

/**
 * 最近阅读历史主面板：本机防抖记录的访问与进度，支持搜索、打开精读、
 * 删单条、暂停记录开关与两步确认清空；数据绝不进入备份。
 */
export function ReadingHistoryPane({
  settings,
  savedUrlSet,
  webViewSuppressed,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onToast,
}: ReadingHistoryPaneProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [items, setItems] = useState<ReadingHistoryEntry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [readingEntry, setReadingEntry] = useState<ReadingHistoryEntry | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  const paused = settings?.reading.recordHistory === false
  const bridge = getR23Bridge()

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query])

  const reload = useCallback(async () => {
    if (!bridge?.readingHistory?.list) {
      setUnavailable(true)
      setItems([])
      setTotal(0)
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const result = await bridge.readingHistory.list({
        ...(debouncedQuery.trim() ? { query: debouncedQuery.trim() } : {}),
        limit: 200,
      })
      if (!result?.ok) {
        setLoadError(result?.error || t('r23.history.unavailable'))
        setItems([])
        setTotal(0)
        return
      }
      setUnavailable(false)
      setItems(Array.isArray(result.items) ? result.items : [])
      setTotal(Number(result.total ?? result.items?.length ?? 0))
    } catch {
      setLoadError(t('r23.history.unavailable'))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [bridge, debouncedQuery, t])

  useEffect(() => {
    void reload()
  }, [reload, reloadToken])

  const toggleRecording = () => {
    const next = paused
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, recordHistory: next },
    }))
    onToast?.(next ? t('r23.history.resumeRecording') : t('r23.history.pauseRecording'))
  }

  const handleRemove = async (entry: ReadingHistoryEntry) => {
    if (!bridge?.readingHistory?.remove) return
    try {
      const result = await bridge.readingHistory.remove(entry.url)
      if (result?.ok) {
        setItems((prev) => prev.filter((item) => item.normalizedUrl !== entry.normalizedUrl))
        setTotal((prev) => Math.max(0, prev - 1))
        onToast?.(t('r23.history.removed'))
      }
    } catch {
      onToast?.(t('r23.history.unavailable'))
    }
  }

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    if (!bridge?.readingHistory?.clear) return
    try {
      await bridge.readingHistory.clear()
      setConfirmClear(false)
      setItems([])
      setTotal(0)
      onToast?.(t('r23.history.clearDone'))
      setReloadToken((value) => value + 1)
    } catch {
      onToast?.(t('r23.history.unavailable'))
    }
  }

  const activeSourceItem = useMemo(
    () => (readingEntry ? entryToSourceItem(readingEntry) : null),
    [readingEntry],
  )

  if (readingEntry && activeSourceItem) {
    return (
      <ArticleReaderPane
        source={activeSourceItem}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => setReadingEntry(null)}
        backLabel={t('r23.history.title')}
        isSaved={savedUrlSet?.has(activeSourceItem.url) ?? false}
        savedUrls={savedUrlSet}
        onToggleSave={(source) => onToggleSaveArticle?.(source)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
      />
    )
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
        <div className="mx-auto max-w-[760px] space-y-5">
          <header className="space-y-3 border-b border-[var(--rule)] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  {t('r23.history.title')}
                </h1>
                <p className="gn-meta text-[var(--ink-muted)]">
                  {t('r23.history.countLabel', { count: total })} · {t('r23.history.emptyDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={paused ? <Play size={13} /> : <Pause size={13} />}
                  aria-pressed={paused}
                  onClick={toggleRecording}
                >
                  {paused ? t('r23.history.resumeRecording') : t('r23.history.pauseRecording')}
                </EditorialButton>
                <EditorialButton
                  variant={confirmClear ? 'danger' : 'ghost'}
                  size="sm"
                  icon={<Trash2 size={13} />}
                  disabled={items.length === 0 && !confirmClear}
                  onClick={() => void handleClear()}
                >
                  {confirmClear ? t('r23.history.confirmClear') : t('r23.history.clearAll')}
                </EditorialButton>
                {confirmClear && (
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setConfirmClear(false)
                      onToast?.(t('r23.history.cancelledClear'))
                    }}
                  >
                    {t('common.cancel')}
                  </EditorialButton>
                )}
              </div>
            </div>
            {paused && (
              <p
                role="status"
                className="rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 gn-caption text-[var(--ink)]"
              >
                {t('r23.history.pausedNotice')}
              </p>
            )}
            <div className="gn-watchlist-search">
              <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('r23.history.searchPlaceholder')}
                aria-label={t('r23.history.searchAria')}
                className="gn-watchlist-search-input"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t('watchlist.clearSearch')}
                  onClick={() => setQuery('')}
                  className="gn-icon-btn size-5"
                >
                  <X size={12} aria-hidden />
                </button>
              )}
            </div>
          </header>

          {unavailable ? (
            <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-5 text-center">
              <p className="gn-caption text-[var(--ink)]">{t('r23.history.unavailable')}</p>
            </div>
          ) : loading && items.length === 0 ? (
            <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4 text-center text-[var(--ink-subtle)]">
              {t('common.loading')}
            </p>
          ) : loadError && items.length === 0 ? (
            <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-5 text-center">
              <p role="alert" className="gn-caption text-[var(--ink)]">{loadError}</p>
              <div className="mt-2 flex justify-center">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<RefreshCw size={13} />}
                  onClick={() => setReloadToken((value) => value + 1)}
                >
                  {t('common.retry')}
                </EditorialButton>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="space-y-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-8 text-center">
              <p className="font-editorial gn-subtitle font-semibold text-[var(--ink)]">{t('r23.history.empty')}</p>
              <p className="gn-meta text-[var(--ink-muted)]">{t('r23.history.emptyDesc')}</p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {items.map((entry) => {
                const percent = Math.round(Math.max(0, Math.min(1, entry.progressRatio)) * 100)
                return (
                  <li
                    key={entry.normalizedUrl}
                    className="flex items-start gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      aria-label={t('r23.history.openEntry')}
                      onClick={() => setReadingEntry(entry)}
                      className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
                    >
                      <span className="gn-ui line-clamp-2 font-semibold text-[var(--ink)]">{entry.title}</span>
                      <span className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--ink-muted)]">
                        <span>{entry.sourceLabel || entry.platform}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} aria-hidden />
                          {formatRelativeTimeZh(entry.lastReadAt)}
                        </span>
                        <span>{t('r23.history.visitCount', { count: entry.visitCount })}</span>
                        <span>{t('r23.history.progressLabel', { percent })}</span>
                      </span>
                      <span className="gn-reading-progress-track mt-1 w-full" aria-hidden="true">
                        <span
                          className="gn-reading-progress-fill block"
                          style={{ transform: `scaleX(${Math.max(0, Math.min(1, entry.progressRatio))})` }}
                        />
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="gn-icon-btn size-7"
                        aria-label={t('r23.history.openEntry')}
                        title={t('r23.history.openEntry')}
                        onClick={() => setReadingEntry(entry)}
                      >
                        <BookOpen size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="gn-icon-btn size-7"
                        aria-label={t('r23.history.removeEntry')}
                        title={t('r23.history.removeEntry')}
                        onClick={() => void handleRemove(entry)}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
      <ScrollToTopButton scrollRef={scrollRef} resetKey={`${debouncedQuery}:${items.length}`} />
    </div>
  )
}
