import { useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { CommandItem } from '@/components/modals/palette-types'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { CornerDownLeft, Search, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { usePaletteSearch } from './usePaletteSearch'

export function PaletteInput({
  filteredItems,
  inLibrary,
  highlightedIdx,
  inputRef,
  query,
  handleKeyDown,
  setHighlightedId,
  setQuery,
  searchingLocal,
  searchFailed,
  retry, onSave, canSave,
}: {
  inLibrary: boolean
  filteredItems: CommandItem[]
  highlightedIdx: number
  inputRef: React.RefObject<HTMLInputElement | null>
  query: string
  handleKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void
  setHighlightedId: React.Dispatch<React.SetStateAction<string | null>>
  setQuery: React.Dispatch<React.SetStateAction<string>>
  searchingLocal: boolean
  searchFailed: boolean
  retry: () => void
  onSave: () => void
  canSave: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="gn-focus-frame flex items-center gap-2.5 border-b border-[var(--rule)] px-4 py-3">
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
        placeholder={inLibrary ? t('r36.search.placeholder') : t('modals.searchLocalNewsTitlesText')}
        aria-label={t(inLibrary ? 'r36.search.placeholder' : 'modals.searchForNewsOrOrders')}
        className="gn-ui min-w-0 w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
      />
      {searchingLocal && (
        <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{t('modals.searching')}</span>
      )}
      {searchFailed && (
        <EditorialButton
          type="button"
          variant="plain" className="gn-meta shrink-0 rounded-[var(--r-sm)] px-2 py-1 text-[var(--vermilion)] hover:bg-[var(--vermilion-soft)]"
          onClick={() => {
            retry()
            inputRef.current?.focus()
          }}
        >{t('modals.localRetrievalFailedTryAgain')}</EditorialButton>
      )}
      {query && <EditorialButton variant="icon" aria-label={t('watchlist.clearSearch')} onClick={() => {
        setQuery('')
        setHighlightedId(null)
        inputRef.current?.focus()
      }}><X size={14} /></EditorialButton>}
      {query.trim() && <EditorialButton size="sm" disabled={!canSave} onClick={onSave}>
        {t('r23.palette.saveSearch')}
      </EditorialButton>}
      <kbd className="gn-kbd shrink-0">Esc</kbd>
    </div>
  )
}

export function PaletteFooter({ searchResult, searchingLocal, searchFailed, count }: Pick<ReturnType<typeof usePaletteSearch>,
  'searchResult' | 'searchingLocal' | 'searchFailed'> & { count: number }) {
  const { t } = useI18n()
  const [syntax, setSyntax] = useState(false)
  return (
    <footer className="gn-meta flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-4 py-2 text-[var(--ink-subtle)]">
      <div className="flex items-center gap-3">
        <EditorialButton variant="link" aria-expanded={syntax} onClick={() => setSyntax(!syntax)}>{t('r40.syntax')}</EditorialButton>
        <span className="inline-flex items-center gap-1">
          <kbd className="gn-kbd">↑↓</kbd>
          <span>{t('modals.choose')}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="gn-kbd">
            <CornerDownLeft size={14} />
          </kbd>
          <span>{t('modals.open')}</span>
        </span>
      </div>
      <span role="status" className="tabular-nums" title={searchResult && !searchingLocal
        ? `${searchResult.mode.toUpperCase()} · ${searchResult.tookMs}ms` : undefined}>
        {searchingLocal ? t('modals.searching') : searchFailed ? t('modals.localSearchFailed') : searchResult?.totalMatched && searchResult.totalMatched > count
          ? t('r36.search.count', { shown: count, total: searchResult.totalMatched })
          : t('modals.results', { length: count })}
      </span>
      {syntax && <p className="w-full break-words">{t('r23.palette.operatorHint')}</p>}
    </footer>
  )
}
