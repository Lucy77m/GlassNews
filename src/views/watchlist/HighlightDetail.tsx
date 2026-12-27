import type { ToastFn } from '@/lib/toast-store'
import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { BookOpen, Copy } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { requestConfirm } from '@/lib/confirm-store'
import { useUnsavedDraft } from '@/lib/unsaved-drafts'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { ArticleHighlight } from '@/contracts/r8'
import { HIGHLIGHT_CATEGORIES } from '@/contracts/r23'
import { normalizeHighlightCategory } from '@/lib/highlight-export'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { formatCitationQuote } from '@/lib/highlight-anchor'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { COLOR_LABELS, CATEGORY_LABELS } from './highlight-labels'
import type { HighlightsWallState } from './useHighlightsWallState'
import { useHighlightExports } from './useHighlightExports'

/** One highlight: its source, quote, colour, category and note, with the export actions in a menu. */
export function HighlightDetail({ active, state, settings, noteDraft, extraActions, topSlot, onToast, onLocate }: {
  active: ArticleHighlight
  state: HighlightsWallState
  settings?: SettingsV1
  noteDraft: ReturnType<typeof useUnsavedDraft>
  extraActions?: React.ReactNode
  topSlot?: React.ReactNode
  onToast?: ToastFn
  onLocate: () => void
}) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const { handleSaveAllDigest, handleExportJson, handleWriteAllToVault } = useHighlightExports({
    list: state.filteredHighlights, vaultDirectory: settings?.vault.directory, onToast,
  })

  const handleSaveNote = async () => {
    try {
      await state.updateHighlightItem(active.id, { note: noteDraft.value })
      noteDraft.settle(noteDraft.value)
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

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="gn-section-py min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
      <div className="mx-auto max-w-[760px] space-y-6">
        {topSlot}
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
              onClick={onLocate}
            >{t('watchlist.locateTheOriginalText')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Copy size={14} />}
              onClick={() => void handleCopyCitation()}
            >{t('common.copyCitation')}</EditorialButton>
            <MoreActions label={t('common.moreActions')}>
              <MenuItem onClick={() => void handleSaveAllDigest()}>{t('watchlist.exportSummaryMd')}</MenuItem>
              <MenuItem onClick={handleExportJson}>{t('r23.highlight.exportJson')}</MenuItem>
              <MenuItem onClick={() => void handleWriteAllToVault()}>{t('modals.writeToNoteLibrary')}</MenuItem>
              {/^https?:\/\//i.test(active.articleUrl) && (
                <MenuItem onClick={() => void openExternalUrl(active.articleUrl)}>{t('watchlist.originalWebPage')}</MenuItem>
              )}
              <MenuItem onClick={() => void handleDelete()}>{t('settings.delete')}</MenuItem>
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
              value={noteDraft.value}
              onChange={(e) => noteDraft.set(e.target.value)}
              placeholder={t('watchlist.supplementThisExcerptWithBackground')}
              className="gn-watchlist-note-textarea"
            />
            <div className="flex justify-end">
              <EditorialButton
                variant="secondary"
                size="sm"
                disabled={noteDraft.value.trim() === active.note.trim()}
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
