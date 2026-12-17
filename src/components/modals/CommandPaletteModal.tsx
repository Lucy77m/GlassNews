import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { CornerDownLeft, Search } from 'lucide-react'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type { SearchHit, SearchScope, SearchTimeRange } from '@/contracts/r8'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { ViewId } from '@/lib/workspace-filters'
import type { PaperThemeId } from '@/styles/palette'
import { CachedArticlePreview } from './CachedArticlePreview'
import { PaletteResultsList } from './PaletteResultsList'
import { usePaletteCommandItems, type CommandGroupId } from './usePaletteCommandItems'
import { usePaletteSearch } from './usePaletteSearch'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type CommandPaletteModalProps = {
  clusters: TopicCluster[]
  activeClusterId: string
  view: ViewId
  paperTheme: PaperThemeId
  focusMode: boolean
  rightRailCollapsed: boolean
  canOpenContrast?: boolean
  networkMode?: NetworkMode
  exiting?: boolean
  onSelectReading:(tab:"saved"|"highlights",id:string,url:string)=>void
  onSelectDebate:(id:string)=>void
  onSelectCluster: (id: string) => void | Promise<void>
  onSelectSource?: (hit: { url: string; title: string; platform?: Platform; sourceLabel?: string; topicId?: string }) => void
  onSelectView: (view: ViewId) => void
  onSelectPaperTheme: (theme: PaperThemeId) => void
  onSyncAll?: () => void
  onToggleNetworkMode?: () => void
  onToggleFocusMode: () => void
  onToggleRightRail: () => void
  onOpenContrast: () => void
  onOpenBriefing?: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onOpenSettings: () => void
  onOpenHelp: () => void
  onClose: () => void
}

const SCOPE_OPTIONS: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', get label() { return tr('common.all') } },
  { value: 'topics', get label() { return tr('modals.hotspot') } },
  { value: 'sources', get label() { return tr('modals.source') } },
  { value: 'articles', get label() { return tr('modals.text') } },
  { value: 'saved', get label() { return tr('modals.collect') } },
  { value: 'highlights', get label() { return tr('modals.extract') } },
  { value: 'github', label: 'GitHub' },
  { value: 'debates', get label() { return tr('modals.debate') } },
]

const TIME_RANGE_OPTIONS: Array<{ value: SearchTimeRange; label: string }> = [
  { value: 'all', get label() { return tr('modals.noTimeLimit') } },
  { value: '24h', label: '24h' },
  { value: '7d', get label() { return tr('modals.7Days') } },
  { value: '30d', get label() { return tr('modals.30Days') } },
]


const GROUP_LABELS: Record<CommandGroupId, string> = {
  get search() { return tr('modals.localFullTextSearch') },
  get topics() { return tr('modals.realTimeHotTopics') },
  get views() { return tr('modals.navigationView') },
  get themes() { return tr('modals.paperAndInk') },
  get actions() { return tr('modals.commonOperations') },
}

const GROUP_ORDER: CommandGroupId[] = ['search', 'topics', 'views', 'themes', 'actions']

export function CommandPaletteModal({
  clusters,
  activeClusterId,
  view,
  paperTheme,
  focusMode,
  rightRailCollapsed,
  canOpenContrast = false,
  networkMode = 'cn-direct',
  exiting = false,
  onSelectDebate, onSelectReading,
  onSelectCluster,
  onSelectSource,
  onSelectView,
  onSelectPaperTheme,
  onSyncAll,
  onToggleNetworkMode,
  onToggleFocusMode,
  onToggleRightRail,
  onOpenContrast,
  onOpenBriefing,
  onOpenCapture,
  onOpenExport,
  onOpenSettings,
  onOpenHelp,
  onClose,
}: CommandPaletteModalProps) {
  const { t } = useI18n()
  
  const cardRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [timeRange, setTimeRange] = useState<SearchTimeRange>('all')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const { searchResult, searchingLocal, searchFailed, retry } = usePaletteSearch(query, scope, timeRange)
  const filteredSearch = scope !== 'all' || timeRange !== 'all'

  const [preview, setPreview] = useState<SearchHit | null>(null)
  const returnToResults = () => {
    setPreview(null)
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
  }
  useDialogFocus(cardRef, preview ? returnToResults : onClose, !exiting)

  const allItems = usePaletteCommandItems({
    query,
    searchResult,
    clusters,
    activeClusterId,
    view,
    paperTheme,
    focusMode,
    rightRailCollapsed,
    canOpenContrast,
    networkMode,
    onSelectReading,
    onSelectDebate,
    onSelectCluster,
    onSelectSource,
    onSelectView,
    onSelectPaperTheme,
    onSyncAll,
    onToggleNetworkMode,
    onToggleFocusMode,
    onToggleRightRail,
    onOpenContrast,
    onOpenBriefing,
    onOpenCapture,
    onOpenExport,
    onOpenSettings,
    onOpenHelp,
    onClose,
    setHighlightedId,
    setPreview,
  })
  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    // Built-ins and live clusters cannot satisfy scope/time filters.
    if (filteredSearch) return allItems.filter((item) => item.group === 'search')
    if (!trimmed) return allItems
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    return allItems.filter((item) => {
      if (item.group === 'search') return true
      const haystack = `${item.label} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase()
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [allItems, query, filteredSearch])

  // Local hits arrive after built-in commands. Preserve a deliberate choice
  // instead of allowing the insertion to silently retarget the Enter key.
  const highlightedIdx = Math.max(0, filteredItems.findIndex((item) => item.id === highlightedId))

  useEffect(() => {
    const target = itemRefs.current[highlightedIdx]
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIdx, query, scope, timeRange, searchResult, preview])

  const groupedSections = useMemo(() => {
    let cursor = 0
    return GROUP_ORDER.map((groupId) => {
      const items = filteredItems.filter((item) => item.group === groupId)
      const indexed = items.map((item) => ({ item, index: cursor++ }))
      return { groupId, label: GROUP_LABELS[groupId], entries: indexed }
    }).filter((section) => section.entries.length > 0)
  }, [filteredItems])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedId(filteredItems[(highlightedIdx + 1) % filteredItems.length].id)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setHighlightedId(filteredItems[(highlightedIdx - 1 + filteredItems.length) % filteredItems.length].id)
      return
    }
    if (event.key === 'Enter') {
      if (filteredItems.length === 0) return
      event.preventDefault()
      const selected = filteredItems[highlightedIdx] ?? filteredItems[0]
      selected?.run()
    }
  }

  const results = !preview && (
    <>
        <div className="flex items-center gap-2.5 border-b border-[var(--rule)] px-4 py-3">
          <Search size={16} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="command-results"
            aria-activedescendant={
              filteredItems[highlightedIdx] ? `command-${filteredItems[highlightedIdx].id}` : undefined
            }
            data-autofocus
            ref={inputRef}
            value={query}
            onKeyDown={handleKeyDown}
            onChange={(event) => {
              setHighlightedId(null)
              setQuery(event.target.value)
            }}
            placeholder={t('modals.searchLocalNewsTitlesText')}
            aria-label={t('modals.searchForNewsOrOrders')}
            className="gn-ui min-w-0 w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {searchingLocal && (
            <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{t('modals.searching')}</span>
          )}
          {searchFailed && (
            <button
              type="button"
              className="gn-meta shrink-0 rounded-[var(--r-sm)] px-2 py-1 text-[var(--vermilion)] hover:bg-[var(--vermilion-soft)]"
              onClick={() => {
                retry()
                inputRef.current?.focus()
              }}
            >{t('modals.localRetrievalFailedTryAgain')}</button>
          )}
          {!searchingLocal && searchResult && query.trim().length > 0 && (
            <span className="gn-meta shrink-0 rounded-[var(--r-pill)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[12px] text-[var(--ink-subtle)]">
              {searchResult.mode === 'fts5' ? 'FTS5' : t('modals.accurate')} · {searchResult.tookMs}ms
            </span>
          )}
          <kbd className="gn-kbd shrink-0">Esc</kbd>
        </div>

        <div
          aria-label={t('modals.searchScopeAndTimeFilter')}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-4 py-2"
        >
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('modals.searchScope')}>
            {SCOPE_OPTIONS.map((opt) => {
              const active = scope === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setHighlightedId(null)
                    setScope(opt.value)
                    inputRef.current?.focus()
                  }}
                  aria-pressed={active}
                  className={cn(
                    'cursor-pointer rounded-[var(--r-pill)] px-2.5 py-0.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label={t('modals.timeRange')}>
            {TIME_RANGE_OPTIONS.map((opt) => {
              const active = timeRange === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setHighlightedId(null)
                    setTimeRange(opt.value)
                    inputRef.current?.focus()
                  }}
                  aria-pressed={active}
                  className={cn(
                    'cursor-pointer rounded-[var(--r-pill)] px-2 py-0.5 text-[12px] transition-colors',
                    active
                      ? 'border border-[var(--rule-strong)] bg-[var(--surface)] font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-subtle)] hover:text-[var(--ink)]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <PaletteResultsList
          groupedSections={groupedSections}
          highlightedIdx={highlightedIdx}
          itemRefs={itemRefs}
          searchingLocal={searchingLocal}
          searchFailed={searchFailed}
          filteredSearch={filteredSearch}
          query={query}
          setHighlightedId={setHighlightedId}
        />

        <div className="gn-meta flex items-center justify-between border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-4 py-2 text-[var(--ink-subtle)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="gn-kbd">↑↓</kbd>
              <span>{t('modals.choose')}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="gn-kbd">
                <CornerDownLeft size={11} />
              </kbd>
              <span>{t('modals.open')}</span>
            </span>
          </div>
          <span role="status" className="tabular-nums">
            {searchingLocal ? t('modals.searching') : searchFailed ? t('modals.localSearchFailed') : t('modals.results', { length: filteredItems.length })}
          </span>
        </div>
    </>
  )

  return (
    <dialog open
      className={cn(
        'fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-start justify-center border-0 bg-[var(--scrim)] px-4 pt-[max(60px,11vh)] pb-6 backdrop-blur-[3px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.siteWideSearchAndQuick')}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div
        ref={cardRef}
        className={cn(
          'relative flex max-h-[min(72vh,calc(100vh-92px))] w-[min(620px,92vw)] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-popover)]',
          exiting ? 'animate-modal-out' : 'animate-modal-in',
        )}
      >
        {preview ? (
          <CachedArticlePreview hit={preview} query={query} onBack={returnToResults} onClose={onClose} />
        ) : (
          results
        )}
      </div>
    </dialog>
  )
}
