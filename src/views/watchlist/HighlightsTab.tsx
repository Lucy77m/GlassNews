import { saveGeneratedFile } from '@/platform/save-generated-file'
import type { ToastFn } from '@/lib/toast-store'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import {
  BookOpen,
  Copy,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { MoreActions } from '@/components/common/MoreActions'
import { ListState, PaneState } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
import { useUnsavedDraft } from '@/lib/unsaved-drafts'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { HIGHLIGHT_CATEGORIES, type HighlightCategory } from '@/contracts/r23'
import { buildHighlightsDigestMarkdown } from '@/lib/export-markdown'
import { buildHighlightsJsonExport, normalizeHighlightCategory } from '@/lib/highlight-export'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { formatCitationQuote } from '@/lib/highlight-anchor'
import {
  emitHighlightsChanged,
  subscribeHighlightsChanged,
} from '@/lib/use-article-highlights'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

export type HighlightColorFilter = 'all' | HighlightColor
export type HighlightCategoryFilter = 'all' | HighlightCategory

const COLOR_LABELS: Record<HighlightColor, string> = {
  get amber() { return tr('common.amber') },
  get pine() { return tr('common.pineGreen') },
  get vermilion() { return tr('common.cinnabar') },
}

const CATEGORY_LABELS: Record<HighlightCategory, string> = {
  get fact() { return tr('r23.highlight.category.fact') },
  get insight() { return tr('r23.highlight.category.insight') },
  get quote() { return tr('r23.highlight.category.quote') },
  get verify() { return tr('r23.highlight.category.verify') },
}

function highlightToSourceItem(hl: ArticleHighlight): SourceItem {
  return {
    id: `hl-src-${hl.id}`,
    platform: (hl.platform || 'rss') as Platform,
    sourceLabel: hl.sourceLabel,
    region: 'cn',
    title: hl.articleTitle || hl.articleUrl,
    excerpt: hl.quoteText,
    url: hl.articleUrl,
    publishedAt: hl.createdAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

export interface HighlightsWallState {
  highlights: ArticleHighlight[]
  loading: boolean
  loadFailed: boolean
  reload: () => void
  clearFilters: () => void
  colorFilter: HighlightColorFilter
  setColorFilter: (color: HighlightColorFilter) => void
  categoryFilter: HighlightCategoryFilter
  setCategoryFilter: (category: HighlightCategoryFilter) => void
  searchQuery: string
  setSearchQuery: (q: string) => void
  filteredHighlights: ArticleHighlight[]
  selectedId: string
  setSelectedId: (id: string) => void
  activeHighlight: ArticleHighlight | null
  readingHighlight: ArticleHighlight | null
  setReadingHighlight: (hl: ArticleHighlight | null) => void
  updateHighlightItem: (
    id: string,
    patch: { color?: HighlightColor; note?: string; category?: HighlightCategory },
  ) => Promise<void>
  deleteHighlightItem: (id: string) => Promise<void>
}

export function useHighlightsWallState(enabled: boolean,initial?:ArticleHighlight): HighlightsWallState {
  const [highlights, setHighlights] = useState<ArticleHighlight[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [colorFilter, setColorFilter] = useState<HighlightColorFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<HighlightCategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initial?.id??'')
  const [readingHighlight, setReadingHighlight] = useState<ArticleHighlight | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getPlatformAdapter().highlights.list({ limit: 400 })
      if(initial&&!list.some(row=>row.id===initial.id)){
        const target=(await getPlatformAdapter().highlights.list({articleUrl:initial.articleUrl,limit:500})).find(h=>h.id===initial.id)
        if(target) list.unshift(target)
      }
      setHighlights(list)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [initial])

  useEffect(() => {
    if (!enabled) return
    void reload()
    return subscribeHighlightsChanged(() => {
      void reload()
    })
  }, [enabled, reload])

  const filteredHighlights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return highlights.filter((item) => {
      if (colorFilter !== 'all' && item.color !== colorFilter) return false
      if (categoryFilter !== 'all' && normalizeHighlightCategory(item.category) !== categoryFilter) return false
      if (!q) return true
      return (
        item.quoteText.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.articleTitle.toLowerCase().includes(q) ||
        (item.sourceLabel?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [categoryFilter, colorFilter, highlights, searchQuery])

  const activeHighlight = useMemo(
    () =>
      filteredHighlights.find((item) => item.id === selectedId) ??
      filteredHighlights[0] ??
      null,
    [filteredHighlights, selectedId],
  )

  const updateHighlightItem = useCallback(
    async (id: string, patch: { color?: HighlightColor; note?: string; category?: HighlightCategory }) => {
      const updated = await getPlatformAdapter().highlights.update({ id, ...patch })
      if (updated) {
        setHighlights((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        emitHighlightsChanged()
      }
    },
    [],
  )

  const deleteHighlightItem = useCallback(async (id: string) => {
    const ok = await getPlatformAdapter().highlights.remove(id)
    if (ok) {
      setHighlights((prev) => prev.filter((item) => item.id !== id))
      setReadingHighlight((prev) => (prev?.id === id ? null : prev))
      emitHighlightsChanged()
    }
  }, [])

  return {
    highlights,
    loading,
    loadFailed,
    reload: () => void reload(),
    clearFilters: () => {
      setColorFilter('all')
      setCategoryFilter('all')
      setSearchQuery('')
    },
    colorFilter,
    setColorFilter,
    categoryFilter,
    setCategoryFilter,
    searchQuery,
    setSearchQuery,
    filteredHighlights,
    selectedId,
    setSelectedId,
    activeHighlight,
    readingHighlight,
    setReadingHighlight,
    updateHighlightItem,
    deleteHighlightItem,
  }
}

export function HighlightsRail({
  state,
}: {
  state: HighlightsWallState
}) {
  const { t } = useI18n()
  return (
    <div className="space-y-2.5">
      <TextField type="search" labelHidden label={t('watchlist.searchHighlightedExcerpts')}
        placeholder={t('watchlist.searchExcerptsAnnotationsOrArticle')} value={state.searchQuery} onChange={state.setSearchQuery} />
      <div className="flex flex-wrap items-center gap-1">
        <div role="group" aria-label={t('watchlist.filterByHighlightColor')} className="contents">
          {(['all', 'amber', 'pine', 'vermilion'] as const).map((color) => (
            <FilterChip key={color} pressed={state.colorFilter === color} onClick={() => state.setColorFilter(color)}
              icon={color !== 'all' && <span aria-hidden="true" className={cn('gn-hl-dot', `gn-hl-dot-${color}`)} />}>
              {color === 'all' ? t('common.all') : COLOR_LABELS[color]}
            </FilterChip>
          ))}
        </div>
        <SelectField size="sm" labelHidden label={t('r23.highlight.filterByCategory')} value={state.categoryFilter} onChange={state.setCategoryFilter}
          options={[{ value: 'all', label: t('r31.watchlist.allCategories') }, ...HIGHLIGHT_CATEGORIES.map((category) => ({ value: category, label: CATEGORY_LABELS[category] }))]} />
      </div>

      {state.loading && state.highlights.length === 0 ? (
        <ListState kind="loading" title={t('watchlist.loadingHighlightedExcerpts')} />
      ) : state.loadFailed && state.highlights.length === 0 ? null : state.highlights.length === 0 ? (
        <ListState kind="empty" title={t('r31.watchlist.railEmpty')} />
      ) : state.filteredHighlights.length === 0 ? (
        <ListState kind="empty" title={t('watchlist.thereAreCurrentlyNoMatching')}
          action={<EditorialButton onClick={state.clearFilters}>{t('pulse.clearFilters')}</EditorialButton>} />
      ) : (
        <div className="space-y-1.5">
          {state.filteredHighlights.map((item) => {
            const isActive = state.activeHighlight?.id === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => {
                  state.setSelectedId(item.id)
                  state.setReadingHighlight(null)
                }}
                className="gn-feed-row"
              >
                <p className="gn-caption line-clamp-2 text-[var(--ink)]">{item.quoteText}</p>
                {item.note && (
                  <p className="gn-meta mt-1 line-clamp-1 text-[var(--ink-muted)]">{t('watchlist.annotation')}{item.note}
                  </p>
                )}
                <span className="gn-meta mt-1 block truncate text-[var(--ink-muted)]">
                  <span className={cn('gn-hl-dot mr-1.5 inline-block', `gn-hl-dot-${item.color}`)} aria-hidden="true" />{item.articleTitle} · {formatRelativeTimeZh(item.createdAt)}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function HighlightsMainPane({
  state,
  settings,
  webViewSuppressed,
  savedUrlSet,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onGoRealtime,
  onToast,
  extraActions,
}: {
  state: HighlightsWallState
  settings?: SettingsV1
  webViewSuppressed?: boolean
  savedUrlSet: Set<string>
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onGoRealtime: () => void
  onToast?: ToastFn
  extraActions?: React.ReactNode
}) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null)
  const active = state.activeHighlight

  const noteDraft = useUnsavedDraft('highlight:' + (active?.id ?? ''), active?.note ?? '')
  const editingNote = noteDraft.value

  if (state.readingHighlight) {
    const src = highlightToSourceItem(state.readingHighlight)
    return (
      <ArticleReaderPane
        source={src}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => {
          state.setReadingHighlight(null)
          setPendingScrollId(null)
        }}
        backLabel={t('watchlist.returnToHighlightedExcerpt')}
        isSaved={savedUrlSet.has(src.url)}
        savedUrls={savedUrlSet}
        onToggleSave={(item) => onToggleSaveArticle(item)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
        scrollToHighlightId={pendingScrollId}
        onHighlightScrolled={() => setPendingScrollId(null)}
      />
    )
  }

  if (!active) {
    if (state.loading) return <PaneState kind="loading" title={t('watchlist.loadingHighlightedExcerpts')} />
    if (state.loadFailed) {
      return <PaneState kind="error" title={t('watchlist.failedToReadCommentsPlease')}
        action={<EditorialButton variant="primary" size="md" onClick={state.reload}>{t('common.retry')}</EditorialButton>}>
        {t('r31.state.localReadHint')}
      </PaneState>
    }
    if (state.highlights.length > 0) {
      return <PaneState kind="empty" title={t('watchlist.thereAreCurrentlyNoMatching')}
        action={<EditorialButton variant="primary" size="md" onClick={state.clearFilters}>{t('pulse.clearFilters')}</EditorialButton>} />
    }
    return <PaneState kind="empty" title={t('watchlist.noHighlightedExcerptsYet')}
      action={<EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('watchlist.goToRealTimeHot')}</EditorialButton>}>
      {t('watchlist.whenReadingAnyTextUse')}
    </PaneState>
  }

  const handleSaveNote = async () => {
    try {
      await state.updateHighlightItem(active.id, { note: editingNote })
      noteDraft.settle(editingNote)
      onToast?.(t('watchlist.excerptCommentsUpdated'), 'success')
    } catch {
      onToast?.(t('r31.watchlist.noteFailed'), 'error')
    }
  }

  const handleDelete = async () => {
    if (!await requestConfirm({
      title: t('r31.confirm.deleteHighlightTitle', { title: active.articleTitle || active.articleUrl }),
      body: t('r31.confirm.deleteHighlightBody'), confirmLabel: t('settings.delete'), danger: true,
    })) return
    try {
      await state.deleteHighlightItem(active.id)
      onToast?.(t('watchlist.theHighlightedExcerptHasBeen'), 'success')
    } catch {
      onToast?.(t('watchlist.unableToDeleteHighlightedExcerpt'), 'error')
    }
  }

  const handleCopyCitation = async () => {
    const text = formatCitationQuote(
      active.quoteText,
      active.articleTitle,
      active.sourceLabel,
      active.articleUrl,
    )
    try {
      await navigator.clipboard?.writeText(text)
      onToast?.(t('common.copiedWithSourceCitation'), 'success')
    } catch {
      onToast?.(t('modals.copyFailedPleaseCheckClipboard'), 'error')
    }
  }

  const handleSaveAllDigest = async () => {
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    const built = buildHighlightsDigestMarkdown(list)
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: t('watchlist.summaryOfHighlightedExcerpts', { v0: new Date().toISOString().slice(0, 10) }),
      markdown: built.markdown,
    })
    if (res.ok) onToast?.(t('watchlist.exportedExcerptsAsMarkdownNotes', { length: list.length }), 'success')
    else if (!res.canceled && res.error) onToast?.(res.error, 'error')
  }

  const handleExportJson = async () => {
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    try {
      const json = buildHighlightsJsonExport(list)
      const result = await saveGeneratedFile(
        `glassnews-highlights-${new Date().toISOString().slice(0, 10)}.json`,
        json,
      )
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r21.export.failed'), 'error')
      onToast?.(t('r23.highlight.jsonSaved'), 'success')
    } catch {
      onToast?.(t('r23.export.cleanFailed'), 'error')
    }
  }

  const handleWriteAllToVault = async () => {
    if (!settings?.vault.directory) {
      onToast?.(t('modals.pleaseFirstBindTheLocal'), 'warning')
      return
    }
    const list = state.filteredHighlights
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    const dateKey = new Date().toISOString().slice(0, 10)
    const built = buildHighlightsDigestMarkdown(list, { dateKey })
    const res = await getPlatformAdapter().vault.exportMarkdown({
      kind: 'highlights',
      glassnewsId: built.glassnewsId,
      title: t('watchlist.summaryOfHighlightedExcerpts2', { dateKey }),
      markdown: built.markdown,
    })
    if (res.ok) {
      const verb =
        res.action === 'updated'
          ? t('modals.updated')
          : res.action === 'suffixed'
            ? t('modals.newArticleSavedAs')
            : t('modals.hasBeenWritten')
      onToast?.(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || '' }), 'success')
    } else if (res.error) {
      onToast?.(res.error, 'error')
    }
  }

  return (
    renderHighlightsList({ scrollRef, active, t, extraActions, state, setPendingScrollId, handleCopyCitation, handleSaveAllDigest, handleExportJson, handleWriteAllToVault, handleDelete, onToast, editingNote, setEditingNote: noteDraft.set, handleSaveNote })
  )
}

function renderHighlightsList({
  scrollRef,
  active,
  t,
  extraActions,
  state,
  setPendingScrollId,
  handleCopyCitation,
  handleSaveAllDigest,
  handleExportJson,
  handleWriteAllToVault,
  handleDelete,
  onToast,
  editingNote,
  setEditingNote,
  handleSaveNote,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>
  active: ArticleHighlight
  t: ReturnType<typeof useI18n>['t']
  extraActions: React.ReactNode
  state: HighlightsWallState
  setPendingScrollId: React.Dispatch<React.SetStateAction<string | null>>
  handleCopyCitation: () => Promise<void>
  handleSaveAllDigest: () => Promise<void>
  handleExportJson: () => void
  handleWriteAllToVault: () => Promise<void>
  handleDelete: () => Promise<void>
  onToast: ToastFn | undefined
  editingNote: string
  setEditingNote: (text: string) => void
  handleSaveNote: () => Promise<void>
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="gn-section-py min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
      <div className="mx-auto max-w-[760px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-3">
          <div className="gn-caption flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
            <span className={cn('gn-hl-dot', `gn-hl-dot-${active.color}`)} aria-hidden="true" />
            <span className="font-semibold text-[var(--ink)]">{t('r31.watchlist.colorHighlight', { color: COLOR_LABELS[active.color] })}</span>
            <span>·</span>
            <span>{formatRelativeTimeZh(active.createdAt)}</span>
            {active.sourceLabel && (
              <>
                <span>·</span>
                <span>{active.sourceLabel}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {extraActions}
            <AddToDossierButton
              itemKind="highlight"
              entityId={active.id}
              title={active.articleTitle}
              url={active.articleUrl}
              excerpt={active.quoteText}
              compact
            />
            <EditorialButton
              variant="primary"
              size="sm"
              icon={<BookOpen size={14} />}
              onClick={() => {
                state.setReadingHighlight(active)
                setPendingScrollId(active.id)
              }}
            >{t('watchlist.locateTheOriginalText')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Copy size={14} />}
              onClick={() => void handleCopyCitation()}
            >{t('common.copyCitation')}</EditorialButton>
            <MoreActions label={t('common.moreActions')}>
              <button type="button" onClick={() => void handleSaveAllDigest()}>{t('watchlist.exportSummaryMd')}</button>
              <button type="button" onClick={handleExportJson}>{t('r23.highlight.exportJson')}</button>
              <button type="button" onClick={() => void handleWriteAllToVault()}>{t('modals.writeToNoteLibrary')}</button>
              {/^https?:\/\//i.test(active.articleUrl) && (
                <button type="button" onClick={() => void openExternalUrl(active.articleUrl)}>{t('watchlist.originalWebPage')}</button>
              )}
              <button type="button" onClick={() => void handleDelete()}>{t('settings.delete')}</button>
            </MoreActions>
          </div>
        </div>

        <div className="space-y-2">
          <div className="gn-meta text-[var(--ink-subtle)]">{t('watchlist.sourceArticle')}</div>
          <h1 className="font-editorial gn-section-title font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {active.articleTitle}
          </h1>
        </div>

        <blockquote className={cn('gn-hl-quote-card', `gn-hl-quote-card-${active.color}`)}>
          <p className="gn-body leading-relaxed text-[var(--ink)]">{active.quoteText}</p>
        </blockquote>

        <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.highlightColor')}</span>
            <div className="flex items-center gap-1.5" role="group" aria-label={t('watchlist.switchHighlightColor')}>
              {(['amber', 'pine', 'vermilion'] as const).map((color) => (
                <FilterChip
                  key={color}
                  pressed={active.color === color}
                  icon={<span className={cn('gn-hl-dot', `gn-hl-dot-${color}`)} aria-hidden="true" />}
                  onClick={async () => {
                    try {
                      await state.updateHighlightItem(active.id, { color })
                      onToast?.(t('watchlist.switchedToHighlighting', { color: COLOR_LABELS[color] }), 'success')
                    } catch {
                      onToast?.(t('watchlist.unableToChangeHighlightColor'), 'error')
                    }
                  }}
                >{COLOR_LABELS[color]}</FilterChip>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-[var(--rule)] pt-3">
            <span className="gn-caption block font-semibold text-[var(--ink)]">{t('r23.highlight.categoryAria')}</span>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r23.highlight.categoryAria')}>
              {HIGHLIGHT_CATEGORIES.map((category) => {
                const activeCategory = normalizeHighlightCategory(active.category)
                return (
                  <FilterChip
                    key={category}
                    pressed={activeCategory === category}
                    onClick={async () => {
                      try {
                        await state.updateHighlightItem(active.id, { category })
                        onToast?.(t('r23.highlight.categoryUpdated'), 'success')
                      } catch {
                        onToast?.(t('r23.export.cleanFailed'), 'error')
                      }
                    }}
                  >{CATEGORY_LABELS[category]}</FilterChip>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="gn-hl-wall-note" className="gn-caption block font-semibold text-[var(--ink)]">{t('watchlist.personalComments')}</label>
            <textarea
              id="gn-hl-wall-note"
              rows={4}
              value={editingNote}
              onChange={(e) => setEditingNote(e.target.value)}
              placeholder={t('watchlist.supplementThisExcerptWithBackground')}
              className="gn-watchlist-note-textarea"
            />
            <div className="flex justify-end">
              <EditorialButton
                variant="secondary"
                size="sm"
                disabled={editingNote.trim() === active.note.trim()}
                onClick={() => void handleSaveNote()}
              >{t('common.saveComments')}</EditorialButton>
            </div>
          </div>
        </div>
      </div>
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={active.id} />
    </div>
  )
}
