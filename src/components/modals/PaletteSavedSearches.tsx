import { Pin, X } from 'lucide-react'
import type { SavedSearch } from '@/contracts/r23'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { usePaletteSavedSearches } from './usePaletteSavedSearches'

export function PaletteSavedSearches({ saved: state, query, onApply }: {
  saved: ReturnType<typeof usePaletteSavedSearches>
  query: string
  onApply: (saved: SavedSearch) => void
}) {
  const { t } = useI18n()
  const {
    savedSearches, toggleSavedPinned, removeSavedSearch, namingSaved, savedNameRef, savedName,
    setSavedName, saveCurrentSearch, setNamingSaved, cancelNaming,
  } = state
  return (
    <div
      aria-label={t('r23.palette.savedSearches')}
      className="max-h-[min(22vh,144px)] shrink-0 space-y-1.5 overflow-y-auto border-b border-[var(--rule)] px-4 py-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{t('r23.palette.savedSearches')}</span>
        {savedSearches.map((saved) => (
          <span
            key={saved.id}
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 gn-meta transition-colors',
              saved.pinned
                ? 'border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)]'
                : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
            )}
          >
            <button
              type="button"
              onClick={() => onApply(saved)}
              title={`${saved.name} · ${saved.query}`}
              className="max-w-[160px] cursor-pointer truncate rounded-full px-1 hover:text-[var(--ink)]"
            >
              {saved.name}
            </button>
            <button
              type="button"
              aria-label={saved.pinned ? t('r23.palette.unpin') : t('r23.palette.pin')}
              aria-pressed={saved.pinned}
              title={saved.pinned ? t('r23.palette.unpin') : t('r23.palette.pin')}
              onClick={() => void toggleSavedPinned(saved)}
              className="gn-icon-btn size-4"
            >
              <Pin size={14} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={t('r23.palette.removeSaved')}
              title={t('r23.palette.removeSaved')}
              onClick={() => void removeSavedSearch(saved)}
              className="gn-icon-btn size-4"
            >
              <X size={14} aria-hidden />
            </button>
          </span>
        ))}
        {namingSaved ? (
          <span className="inline-flex items-center gap-1">
            <input
              ref={savedNameRef}
              type="text"
              value={savedName}
              maxLength={80}
              aria-label={t('r23.palette.saveSearchName')}
              placeholder={t('r23.palette.saveSearchPlaceholder')}
              onChange={(event) => setSavedName(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void saveCurrentSearch()
                }
              }}
              className="gn-caption h-6 w-[150px] rounded-[var(--r-xs)] border border-[var(--rule-strong)] bg-[var(--surface)] px-1.5 text-[var(--ink)] placeholder:text-[var(--ink-subtle)]"
            />
            <button
              type="button"
              disabled={!savedName.trim() || !query.trim()}
              onClick={() => void saveCurrentSearch()}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule-strong)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--ink)] hover:bg-[var(--surface-tint)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t('r23.palette.saveSearchConfirm')}
            </button>
            <button
              type="button"
              onClick={cancelNaming}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] px-1 py-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
            >
              {t('r23.palette.saveSearchCancel')}
            </button>
          </span>
        ) : (
          <button
            type="button"
            disabled={!query.trim()}
            onClick={() => {
              setSavedName('')
              setNamingSaved(true)
            }}
            className="gn-meta cursor-pointer rounded-full border border-dashed border-[var(--rule-strong)] px-2 py-0.5 text-[var(--ink-muted)] hover:border-[var(--ink-subtle)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {t('r23.palette.saveSearch')}
          </button>
        )}
      </div>
      <p className="gn-meta text-[var(--ink-subtle)]">{t('r23.palette.operatorHint')}</p>
    </div>
  )
}
