import type { LibraryFiltersInput } from '@/contracts/library-match'
import { LibraryFilters } from './LibraryFilters'
import type { SearchScope, SearchTimeRange } from '@/contracts/r8'
import { FilterChip } from '@/components/common/FilterChip'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const SCOPE_OPTIONS: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', get label() { return tr('common.all') } },
  { value: 'library', get label() { return tr('r34.copilot.scopeLibrary') } },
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

export function PaletteScopes({
  scope,
  setHighlightedId,
  setScope,
  inputRef,
  timeRange,
  setTimeRange,
  library,
  setLibrary,
}: {
  library: LibraryFiltersInput
  setLibrary: (next: LibraryFiltersInput) => void
  scope: SearchScope
  setHighlightedId: React.Dispatch<React.SetStateAction<string | null>>
  setScope: React.Dispatch<React.SetStateAction<SearchScope>>
  inputRef: React.RefObject<HTMLInputElement | null>
  timeRange: SearchTimeRange
  setTimeRange: React.Dispatch<React.SetStateAction<SearchTimeRange>>
}) {
  const { t } = useI18n()
  return (
    <div
      aria-label={t('modals.searchScopeAndTimeFilter')}
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-4 py-2"
    >
      <div className="flex w-full flex-wrap items-center gap-1" role="group" aria-label={t('modals.searchScope')}>
        {SCOPE_OPTIONS.map((opt) => {
          return (
            <FilterChip
              key={opt.value}
              pressed={scope === opt.value}
              onClick={() => {
                setHighlightedId(null)
                setScope(opt.value)
                inputRef.current?.focus()
              }}
            >
              {opt.label}
            </FilterChip>
          )
        })}
      </div>
      {scope === 'library' && (
        <LibraryFilters value={library} onChange={(next) => {
          setHighlightedId(null)
          setLibrary(next)
        }} />
      )}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('modals.timeRange')}>
        {TIME_RANGE_OPTIONS.map((opt) => {
          return (
            <FilterChip
              key={opt.value}
              pressed={timeRange === opt.value}
              onClick={() => {
                setHighlightedId(null)
                setTimeRange(opt.value)
                inputRef.current?.focus()
              }}
            >
              {opt.label}
            </FilterChip>
          )
        })}
      </div>
    </div>
  )
}
