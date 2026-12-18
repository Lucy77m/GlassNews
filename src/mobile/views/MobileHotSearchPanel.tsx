import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileSearchResults } from '@/mobile/engine'
import type { MobileTranslateFn } from './time-format'
import { SpotlightText } from './SpotlightText'

export type MobileHotCategory =
  | 'all'
  | 'ai'
  | 'tech'
  | 'finance'
  | 'society'
  | 'global'
  | 'culture'
  | 'sports'

const CATEGORIES: Array<{ id: MobileHotCategory; labelKey: Parameters<MobileTranslateFn>[0] }> = [
  { id: 'all', labelKey: 'mobile.hot.catAll' },
  { id: 'ai', labelKey: 'mobile.hot.catAi' },
  { id: 'tech', labelKey: 'mobile.hot.catTech' },
  { id: 'finance', labelKey: 'mobile.hot.catFinance' },
  { id: 'society', labelKey: 'mobile.hot.catSociety' },
  { id: 'global', labelKey: 'mobile.hot.catGlobal' },
  { id: 'culture', labelKey: 'mobile.hot.catCulture' },
  { id: 'sports', labelKey: 'mobile.hot.catSports' },
]

interface MobileHotSearchPanelProps {
  open: boolean
  query: string
  results: MobileSearchResults | null
  category: MobileHotCategory
  spotlightKeywords: string[]
  t: MobileTranslateFn
  onSelectCategory: (category: MobileHotCategory) => void
  onToggleSearch: () => void
  onQueryChange: (value: string) => void
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
}

/** Stage A4 W6 — extracted hot-feed category strip and inline search panel. */
export function MobileHotSearchPanel({
  open,
  query,
  results,
  category,
  spotlightKeywords,
  t,
  onSelectCategory,
  onToggleSearch,
  onQueryChange,
  onOpenTopic,
  onOpenReader,
}: MobileHotSearchPanelProps) {
  const hasSearchQuery = open && query.trim().length > 0
  return (
    <>
      <div className="flex items-center gap-2">
        <div className="gn-mobile-no-scrollbar flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={cn(
                'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
                category === cat.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
              )}
            >
              {t(cat.labelKey)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onToggleSearch}
          className={cn(
            'gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full border px-2.5',
            open
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
          )}
          aria-label={t('mobile.hot.searchPlaceholder')}
        >
          {open ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
        </button>
      </div>

      {open ? (
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t('mobile.hot.searchPlaceholder')}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
        />
      ) : null}

      {hasSearchQuery && results ? (
        <div className="space-y-3" data-testid="mobile-search-results">
          {results.topics.length === 0 && results.sources.length === 0 ? (
            <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
              {t('mobile.hot.searchEmpty')}
            </div>
          ) : (
            <>
              {results.topics.map((topic) => (
                <article key={topic.id} className="gn-mobile-card p-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenTopic(topic.id)}
                    className="w-full text-left"
                  >
                    <h3 className="gn-mobile-masthead-title text-base font-semibold">
                      <SpotlightText text={topic.headline} keywords={spotlightKeywords} />
                    </h3>
                    {topic.neutral_summary ? (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">
                        {topic.neutral_summary}
                      </p>
                    ) : null}
                  </button>
                </article>
              ))}
              {results.sources.map((src) => (
                <article key={src.id} className="gn-mobile-card p-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenReader(src.url, src.title, null)}
                    className="w-full text-left"
                  >
                    <p className="text-xs text-[var(--muted)]">{src.source_label || src.platform}</p>
                    <h3 className="mt-0.5 text-sm font-medium text-[var(--ink)]">
                      <SpotlightText text={src.title} keywords={spotlightKeywords} />
                    </h3>
                  </button>
                </article>
              ))}
            </>
          )}
        </div>
      ) : null}
    </>
  )
}
