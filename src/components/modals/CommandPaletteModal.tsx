import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type { SearchHit, SearchScope, SearchTimeRange } from '@/contracts/r8'
import { asLibraryKind, type LibraryFiltersInput } from '@/contracts/library-match'
import type { SavedSearch } from '@/contracts/r23'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { ViewId } from '@/lib/workspace-filters'
import type { PaperChoice } from '@/settings/desk-paper'
import type { SettingsSectionId } from '@/settings/schema'
import { consumePaletteIntent } from '@/lib/palette-intent'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { CachedArticlePreview } from './CachedArticlePreview'
import { PaletteResultsList } from './PaletteResultsList'
import { dedupeJumpResults } from './paletteJumpResults'
import { usePaletteCommandItems, type CommandGroupId } from './usePaletteCommandItems'
import { usePaletteSearch } from './usePaletteSearch'
import { PaletteInput, PaletteFooter } from './PaletteInput'
import { PaletteScopes } from './PaletteScopes'
import { PaletteSavedSearches } from './PaletteSavedSearches'
import { usePaletteSavedSearches } from './usePaletteSavedSearches'

export type CommandPaletteModalProps = {
  clusters: TopicCluster[]
  activeClusterId: string
  view: ViewId
  paperTheme: PaperChoice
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
  onSelectPaperTheme: (theme: PaperChoice) => void
  onSyncAll?: () => void
  onToggleNetworkMode?: () => void
  onToggleFocusMode: () => void
  onToggleRightRail: () => void
  onOpenContrast: () => void
  onOpenBriefing?: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onOpenSettings: () => void
  onOpenSettingsSection?: (section: SettingsSectionId) => void
  onSelectDossier?: (id: string) => void
  onSelectLocalDoc?: (id: string, url?: string, findTerm?: string) => void
  onOpenHelp: () => void
  onClose: () => void
}

const VALID_TIME_RANGES: readonly SearchTimeRange[] = ['all', '24h', '7d', '30d']

function asTimeRange(raw: unknown): SearchTimeRange {
  return typeof raw === 'string' && (VALID_TIME_RANGES as readonly string[]).includes(raw)
    ? (raw as SearchTimeRange)
    : 'all'
}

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
  onOpenSettingsSection,
  onSelectDossier,
  onSelectLocalDoc,
  onOpenHelp,
  onClose,
}: CommandPaletteModalProps) {
  const { t } = useI18n()

  const cardRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [query, setQuery] = useState(() => consumePaletteIntent() ?? '')
  const [scope, setScope] = useState<SearchScope>('all')
  const [timeRange, setTimeRange] = useState<SearchTimeRange>('all')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [library, setLibrary] = useState<LibraryFiltersInput>({ includeAliases: true })
  const { searchResult, searchingLocal, searchFailed, retry, tooLong } = usePaletteSearch(query, scope, timeRange, library)
  const inLibrary = scope === 'library'
  const filteredSearch = scope !== 'all' || timeRange !== 'all'

  const savableQuery = tooLong || (inLibrary && (searchingLocal || searchFailed || searchResult?.invalidLibraryFilters)) ? '' : query
  const saved = usePaletteSavedSearches({ query: savableQuery, scope, timeRange, inputRef, library })
  const applySavedSearch = (search: SavedSearch) => {
    setHighlightedId(null)
    setQuery(search.query)
    setScope(search.scope)
    if (search.scope === 'library') {
      setLibrary({ includeAliases: search.filters?.includeAliases !== false, libraryKind: asLibraryKind(search.filters?.libraryKind) })
    }
    setTimeRange(asTimeRange(search.filters?.timeRange))
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
  }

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
    onOpenSettingsSection,
    onSelectDossier,
    onSelectLocalDoc,
    onOpenHelp,
    onClose,
    setHighlightedId,
    setPreview,
  })
  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    // Built-ins and live clusters cannot satisfy scope/time filters.
    if (filteredSearch) return dedupeJumpResults(allItems.filter((item) => item.group === 'search'), scope)
    if (!trimmed) return allItems
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    return dedupeJumpResults(allItems.filter((item) => {
      if (item.group === 'search') return true
      const haystack = `${item.label} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase()
      return tokens.every((tok) => haystack.includes(tok))
    }), scope)
  }, [allItems, query, filteredSearch, scope])

  // Local hits arrive after built-in commands. Preserve a deliberate choice
  // instead of allowing the insertion to silently retarget the Enter key.
  const highlightedIdx = Math.max(0, filteredItems.findIndex((item) =>
    item.id === highlightedId || (highlightedId !== null && item.alternateIds?.includes(highlightedId))))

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
      const label = inLibrary && groupId === 'search' ? t('r34.copilot.scopeLibrary') : GROUP_LABELS[groupId]
      return { groupId, label, entries: indexed }
    }).filter((section) => section.entries.length > 0)
  }, [filteredItems, inLibrary, t])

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
        <PaletteInput {...{ inLibrary, filteredItems, highlightedIdx, inputRef, query, handleKeyDown, setHighlightedId, setQuery, searchingLocal, searchFailed, retry }} />

        <PaletteScopes {...{ library, setLibrary, scope, setHighlightedId, setScope, inputRef, timeRange, setTimeRange }} />

        <PaletteSavedSearches saved={saved} query={savableQuery} onApply={applySavedSearch} />

        <PaletteResultsList
          inLibrary={inLibrary}
          tooLong={tooLong}
          invalidFilters={searchResult?.invalidLibraryFilters}
          groupedSections={groupedSections}
          highlightedIdx={highlightedIdx}
          itemRefs={itemRefs}
          searchingLocal={searchingLocal}
          searchFailed={searchFailed}
          filteredSearch={filteredSearch}
          query={query}
          setHighlightedId={setHighlightedId}
        />

        <PaletteFooter {...{ searchResult, searchingLocal, searchFailed, count: filteredItems.length }} />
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
