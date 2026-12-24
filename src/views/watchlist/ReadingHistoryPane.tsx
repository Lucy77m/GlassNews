import type { ToastFn } from '@/lib/toast-store'
import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Pause,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ReadingHistoryEntry } from '@/contracts/r23'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { ReadingHistoryEntries } from './ReadingHistoryEntries'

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
  onToast?: ToastFn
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

  const requests = useRequestScope(query)
  const reload = useCallback(async () => {
    const current = requests.begin()
    if (query !== debouncedQuery) return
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
      if (!current()) return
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
      if (!current()) return
      setLoadError(t('r23.history.unavailable'))
      setItems([])
      setTotal(0)
    } finally {
      requests.finish(setLoading, current)
    }
  }, [requests, query, bridge, debouncedQuery, t])

  useEffect(() => {
    void reload()
  }, [reload, reloadToken])

  const toggleRecording = () => {
    const next = paused
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, recordHistory: next },
    }))
    onToast?.(next ? t('r23.history.resumeRecording') : t('r23.history.pauseRecording'), 'info')
  }

  const handleRemove = async (entry: ReadingHistoryEntry) => {
    if (!bridge?.readingHistory?.remove) return
    try {
      const result = await bridge.readingHistory.remove(entry.url)
      if (result?.ok) {
        setItems((prev) => prev.filter((item) => item.normalizedUrl !== entry.normalizedUrl))
        setTotal((prev) => Math.max(0, prev - 1))
        onToast?.(t('r23.history.removed'), 'success')
      }
    } catch {
      onToast?.(t('r23.history.unavailable'), 'warning')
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
      onToast?.(t('r23.history.clearDone'), 'success')
      setReloadToken((value) => value + 1)
    } catch {
      onToast?.(t('r23.history.unavailable'), 'warning')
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

  const renderHistoryControls = () => (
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
                onToast?.(t('r23.history.cancelledClear'), 'info')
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
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
        <div className="mx-auto max-w-[760px] space-y-5">
          {renderHistoryControls()}

          <ReadingHistoryEntries items={items} loading={loading} unavailable={unavailable} loadError={loadError}
            onRetry={() => setReloadToken((value) => value + 1)} onOpen={setReadingEntry} onRemove={handleRemove} />
        </div>
      </div>
      <ScrollToTopButton scrollRef={scrollRef} resetKey={`${debouncedQuery}:${items.length}`} />
    </div>
  )
}
