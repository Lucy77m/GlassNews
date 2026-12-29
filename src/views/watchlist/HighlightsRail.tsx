import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { ListState } from '@/components/common/PaneState'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { HIGHLIGHT_CATEGORIES } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { COLOR_LABELS, CATEGORY_LABELS } from './highlight-labels'
import type { HighlightsWallState } from './useHighlightsWallState'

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
                className={cn('gn-feed-row gn-hl-rail-card', `gn-hl-rail-card-${item.color}`)}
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
