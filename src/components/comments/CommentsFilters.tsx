import { Search } from 'lucide-react'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { EXTERNAL_COMMENT_SORT_MODES, type ExternalCommentSortMode } from '@/lib/comment-sort'
import type { SortMode, PlatformFilter, PlatformTab } from './comments-model'

function chipClass(active: boolean): string {
  return cn(
    'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border px-2 py-0.5 transition-colors',
    active
      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
      : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)]',
  )
}

const SORT_LABEL_KEYS: Record<ExternalCommentSortMode, I18nKey> = {
  default: 'r23.comments.sort.default',
  'most-liked': 'r23.comments.sort.mostLiked',
  latest: 'r23.comments.sort.latest',
  'most-replies': 'r23.comments.sort.mostReplies',
}

export function CommentsFilters({
  total,
  tabs,
  activeFilter,
  sort,
  keyword,
  onlyHighLikes,
  onFilterChange,
  onSortChange,
  onKeywordChange,
  onToggleHighLikes,
}: {
  total: number
  tabs: PlatformTab[]
  activeFilter: PlatformFilter
  sort: SortMode
  keyword: string
  onlyHighLikes: boolean
  onFilterChange: (filter: PlatformFilter) => void
  onSortChange: (sort: SortMode) => void
  onKeywordChange: (value: string) => void
  onToggleHighLikes: (value: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r22.comments.filterAria')}>
        <button
          type="button"
          aria-pressed={activeFilter === 'all'}
          onClick={() => onFilterChange('all')}
          className={chipClass(activeFilter === 'all')}
        >
          <span>{t('r22.comments.filterAll')}</span>
          <span className="tabular-nums">{total}</span>
        </button>
        {tabs.map((tab) => (
          <button
            key={tab.platform}
            type="button"
            aria-pressed={activeFilter === tab.platform}
            onClick={() => onFilterChange(tab.platform)}
            className={chipClass(activeFilter === tab.platform)}
          >
            <span>{tab.label}</span>
            <span className="tabular-nums">{tab.count}</span>
          </button>
        ))}
        <label className="gn-focus-frame gn-meta ml-1 inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-1.5 py-0.5 text-[var(--ink-muted)]">
          <Search size={14} aria-hidden />
          <input
            type="search"
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
            placeholder={t('r23.comments.keywordPlaceholder')}
            aria-label={t('r23.comments.keywordPlaceholder')}
            className="w-28 bg-transparent text-[var(--ink)] outline-none placeholder:text-[var(--ink-subtle)]"
          />
        </label>
        <button
          type="button"
          aria-pressed={onlyHighLikes}
          onClick={() => onToggleHighLikes(!onlyHighLikes)}
          className={chipClass(onlyHighLikes)}
        >
          {t('r23.comments.onlyHighLikes')}
        </button>
      </div>
      <div className="flex items-center gap-1" role="group" aria-label={t('r22.comments.sortAria')}>
        {EXTERNAL_COMMENT_SORT_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={sort === mode}
            onClick={() => onSortChange(mode)}
            className={chipClass(sort === mode)}
          >
            {t(SORT_LABEL_KEYS[mode])}
          </button>
        ))}
      </div>
    </div>
  )
}
