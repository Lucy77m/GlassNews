import { SourceMark } from '@/components/common/SourceMark'
import { markedTitleParts } from './paletteSections'
import type { ResultSection } from './palette-types'
import { Check } from 'lucide-react'
import { LibraryMatchLabel, MatchText } from '@/components/common/LibraryMatchText'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import type { CommandGroupId, CommandItem } from './usePaletteCommandItems'

export type PaletteGroupedSection = {
  groupId: CommandGroupId | ResultSection
  label: string
  entries: Array<{ item: CommandItem; index: number }>
}

interface EmptyStateProps {
  inLibrary: boolean
  tooLong: boolean
  invalidFilters?: boolean
  searchingLocal: boolean
  searchFailed: boolean
  filteredSearch: boolean
  query: string
}

function resolveEmptyMessage(props: EmptyStateProps, t: ReturnType<typeof useI18n>['t']): string {
  if (props.tooLong) return t('r36.search.long')
  if (props.invalidFilters) return t('r36.search.invalid')
  if (props.searchingLocal) return t('modals.retrievingLocalContent')
  if (props.searchFailed) return t('modals.unableToRetrieveLocalContent')
  if (props.inLibrary) return t(props.query.trim() ? 'r36.search.none' : 'r36.search.empty')
  if (!props.query.trim()) return t('modals.enterKeywordsToSearchWithin')
  if (props.filteredSearch) return t('modals.thereAreNoMatchingResults')
  return t('modals.noLocalNewsBodyCache', { query: props.query })
}

function OptionLeadingIcon({ item, highlighted }: { item: CommandItem; highlighted: boolean }) {
  if (item.platform) return <SourceMark platform={item.platform} label={item.sourceLabel} />
  const Icon = item.icon
  if (item.themeSwatch) {
    return (
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-[var(--rule-strong)]"
        style={{ backgroundColor: item.themeSwatch.sheet }}
      >
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: item.themeSwatch.accent }}
        />
      </span>
    )
  }
  if (!Icon) return null
  return (
    <Icon
      size={14}
      className={cn(
        'shrink-0',
        highlighted || item.active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
      )}
      aria-hidden
    />
  )
}

function PaletteOptionRow({
  query,
  item,
  index,
  highlighted,
  itemRefs,
  setHighlightedId,
}: {
  query: string
  item: CommandItem
  index: number
  highlighted: boolean
  itemRefs: { current: Array<HTMLButtonElement | null> }
  setHighlightedId: (id: string | null) => void
}) {
  const { t } = useI18n()
  return (
    <button
      ref={(el) => {
        itemRefs.current[index] = el
      }}
      type="button"
      role="option"
      id={`command-${item.id}`}
      tabIndex={-1}
      aria-selected={highlighted}
      onMouseMove={() => setHighlightedId(item.id)}
      onClick={item.run}
      className={cn(
        'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--r-sm)] px-2.5 py-2 text-left transition-colors duration-150',
        highlighted
          ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
          : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <OptionLeadingIcon item={item} highlighted={highlighted} />
        {item.library ? <LibraryResult title={item.label} entry={item.library} /> : (
          <div className="min-w-0">
            <div className="gn-ui flex items-center gap-2 truncate font-medium">
              <span className="truncate">{markedTitleParts(item.label, query).map(({ at, text, hit }) =>
                hit ? <mark key={at}>{text}</mark> : text)}</span>
              {item.active && (
                <Check
                  size={14}
                  className="shrink-0 text-[var(--accent)]"
                  aria-label={t('modals.currentItem')}
                />
              )}
            </div>
            {item.subtitle && (
              <div className="gn-meta truncate text-[var(--ink-subtle)]">
                {item.subtitle}
              </div>
            )}
          </div>
        )}
      </div>

      {highlighted && <span aria-hidden className="gn-meta ml-auto shrink-0 text-[var(--accent)]">{t('r40.enter')}</span>}
      {item.shortcut && (
        <kbd className="gn-kbd shrink-0 tabular-nums">{item.shortcut}</kbd>
      )}
    </button>
  )
}

export function PaletteResultsList({
  groupedSections,
  inLibrary,
  tooLong,
  invalidFilters,
  highlightedIdx,
  itemRefs,
  searchingLocal,
  searchFailed,
  filteredSearch,
  query,
  setHighlightedId,
}: {
  groupedSections: PaletteGroupedSection[]
  inLibrary: boolean
  tooLong: boolean
  invalidFilters?: boolean
  highlightedIdx: number
  itemRefs: { current: Array<HTMLButtonElement | null> }
  searchingLocal: boolean
  searchFailed: boolean
  filteredSearch: boolean
  query: string
  setHighlightedId: (id: string | null) => void
}) {
  const { t } = useI18n()
  const emptyText = groupedSections.length === 0
    ? resolveEmptyMessage(
        { inLibrary, tooLong, invalidFilters, searchingLocal, searchFailed, filteredSearch, query },
        t,
      )
    : ''

  return (
    <div
      role="listbox"
      id="command-results"
      aria-busy={searchingLocal}
      aria-label={t('modals.searchAndCommandResultLists')}
      className="min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-4"
    >
      {!query.trim() && <p className="gn-meta mb-3 px-2.5 text-[var(--ink-muted)]">{t('r23.palette.operatorHint')}</p>}
      {groupedSections.length === 0 ? (
        <div role="status" className="gn-caption px-4 py-10 text-center text-[var(--ink-subtle)]">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-3">
          {groupedSections.map((section) => (
            <div key={section.groupId}>
              <div className="gn-meta px-2.5 pb-1 font-medium text-[var(--ink-subtle)]">
                {section.label}
              </div>
              <div className="space-y-0.5">
                {section.entries.map(({ item, index }) => (
                  <PaletteOptionRow query={query}
                    key={item.id}
                    item={item}
                    index={index}
                    highlighted={index === highlightedIdx}
                    itemRefs={itemRefs}
                    setHighlightedId={setHighlightedId}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function LibraryResult({ title, entry }: { title: string; entry: NonNullable<CommandItem['library']> }) {
  const { matches, kind, snippet } = entry
  return (
    <div className="gn-library-result" data-library-result={kind}>
      <span className="gn-ui truncate font-medium" title={title}>
        <MatchText text={title} matches={matches} />
      </span>
      <LibraryMatchLabel matches={matches} kind={kind} />
      {snippet && snippet !== title && (
        <span className="gn-library-snippet gn-caption line-clamp-2">
          <MatchText text={snippet} matches={matches} />
        </span>
      )}
    </div>
  )
}
