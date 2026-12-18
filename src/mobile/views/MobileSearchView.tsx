import { useCallback, useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { searchMobileLocal } from '@/mobile/engine'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileHighlightRow,
  MobileRepository,
  MobileSourceRow,
  MobileTopicRow,
} from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

type SearchScope = 'all' | 'topics' | 'articles' | 'bookmarks' | 'highlights' | 'offline'

const SCOPES: SearchScope[] = ['all', 'topics', 'articles', 'bookmarks', 'highlights', 'offline']
const MAX_HISTORY = 8

const SCOPE_KEY: Record<SearchScope, Parameters<MobileTranslateFn>[0]> = {
  all: 'mobile.a3.search.scope.all',
  topics: 'mobile.a3.search.scope.topics',
  articles: 'mobile.a3.search.scope.articles',
  bookmarks: 'mobile.a3.search.scope.bookmarks',
  highlights: 'mobile.a3.search.scope.highlights',
  offline: 'mobile.a3.search.scope.offline',
}

interface SearchResults {
  topics: MobileTopicRow[]
  sources: MobileSourceRow[]
  articles: MobileArticleCacheRow[]
  bookmarks: MobileBookmarkRow[]
  highlights: MobileHighlightRow[]
  offline: MobileArticleCacheRow[]
}

const EMPTY_RESULTS: SearchResults = {
  topics: [],
  sources: [],
  articles: [],
  bookmarks: [],
  highlights: [],
  offline: [],
}

interface MobileSearchViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string) => void
}

/**
 * Stage A4 W1 — fully localized local search with scopes (all / topics / articles /
 * bookmarks / highlights / offline), precise per-scope queries and 8-entry history.
 */
export function MobileSearchView({ repo, t, onOpenTopic, onOpenReader }: MobileSearchViewProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS)
  const [history, setHistory] = useState<string[]>([])
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    if (repo) {
      void repo.getSettings().then((settings) => {
        setHistory(settings.searchHistory.slice(0, MAX_HISTORY))
      })
    }
  }, [repo])

  const execute = useCallback(
    async (raw: string) => {
      if (!repo) return
      const trimmed = raw.trim()
      const q = trimmed.toLowerCase()
      if (!q) return
      const res = await searchMobileLocal(repo, trimmed)
      const [bookmarks, highlights, cache] = await Promise.all([
        repo.listBookmarks(),
        repo.listHighlights(),
        repo.listArticleCache(),
      ])
      setResults({
        topics: res.topics,
        sources: res.sources,
        articles: res.articles,
        bookmarks: bookmarks.filter((b) =>
          `${b.title} ${b.excerpt} ${b.platform}`.toLowerCase().includes(q),
        ),
        highlights: highlights.filter((h) =>
          `${h.quote_text} ${h.note} ${h.article_title}`.toLowerCase().includes(q),
        ),
        offline: cache.filter(
          (a) => a.pinned_offline === 1 && `${a.title} ${a.plain_text} ${a.excerpt}`.toLowerCase().includes(q),
        ),
      })
      setSearched(true)
    },
    [repo],
  )

  const runSearch = useCallback(
    async (raw: string) => {
      if (!repo) return
      const trimmed = raw.trim()
      if (!trimmed) return
      setQuery(trimmed)
      await execute(trimmed)
      const nextHistory = [trimmed, ...history.filter((h) => h !== trimmed)].slice(0, MAX_HISTORY)
      setHistory(nextHistory)
      await repo.saveSettings({ searchHistory: nextHistory })
    },
    [repo, history, execute],
  )

  useEffect(() => {
    if (!searched || !query.trim()) return
    const timer = window.setTimeout(() => {
      void execute(query)
    }, 180)
    return () => window.clearTimeout(timer)
    // Re-run when scope changes so per-scope lists stay precise.
  }, [scope, searched, query, execute])

  const clearHistory = useCallback(async () => {
    if (!repo) return
    setHistory([])
    await repo.saveSettings({ searchHistory: [] })
  }, [repo])

  const show = (s: Exclude<SearchScope, 'all'>) => scope === 'all' || scope === s
  const topics = show('topics') ? results.topics : []
  const sources = show('articles') ? results.sources : []
  const bookmarks = show('bookmarks') ? results.bookmarks : []
  const highlights = show('highlights') ? results.highlights : []
  const offline = show('offline') ? results.offline : []
  const totalCount =
    topics.length + sources.length + bookmarks.length + highlights.length + offline.length

  const sectionTitle = (key: Parameters<MobileTranslateFn>[0]) => (
    <p className="mb-1.5 text-xs font-semibold text-[var(--muted)]">{t(key)}</p>
  )

  return (
    <div className="space-y-3 pb-6" data-testid="mobile-search">
      <div className="flex gap-2 rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] p-2">
        <Search className="mt-2.5 h-4 w-4 shrink-0 text-[var(--muted)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runSearch(query)
          }}
          placeholder={t('mobile.a3.reader.findPlaceholder')}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
          data-testid="mobile-search-input"
        />
        <button
          type="button"
          onClick={() => void runSearch(query)}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium"
        >
          {t('mobile.a3.search.submit')}
        </button>
      </div>

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {SCOPES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScope(s)}
            className={cn('gn-mobile-capsule shrink-0 whitespace-nowrap', scope === s && 'border-[var(--ink)] font-semibold')}
            data-testid={`mobile-search-scope-${s}`}
          >
            {t(SCOPE_KEY[s])}
          </button>
        ))}
      </div>

      {history.length > 0 && !searched ? (
        <div className="gn-mobile-card p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-xs font-semibold">{t('mobile.a3.search.history')}</p>
            <button
              type="button"
              onClick={() => void clearHistory()}
              aria-label={t('mobile.a3.search.clearHistory')}
              className="gn-mobile-touch inline-flex items-center gap-1 text-xs text-[var(--muted)]"
              data-testid="mobile-search-clear-history"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {history.map((h) => (
              <button key={h} type="button" onClick={() => void runSearch(h)} className="gn-mobile-capsule text-xs">
                {h}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {!searched ? (
        <p className="py-8 text-center text-sm text-[var(--muted)]">{t('mobile.a3.search.emptyHint')}</p>
      ) : (
        <div className="space-y-3">
          {topics.length > 0 ? (
            <section data-testid="search-section-topics">
              {sectionTitle('mobile.a3.search.scope.topics')}
              <ul className="space-y-2">
                {topics.map((topic) => (
                  <li key={topic.id} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenTopic(topic.id)}
                      className="gn-mobile-touch text-left text-sm font-medium"
                    >
                      {topic.headline}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {sources.length > 0 ? (
            <section data-testid="search-section-articles">
              {sectionTitle('mobile.a3.search.scope.articles')}
              <ul className="space-y-2">
                {sources.map((source) => (
                  <li key={source.id} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(source.url, source.title)}
                      className="gn-mobile-touch text-left text-sm font-medium"
                    >
                      {source.title}
                    </button>
                    {source.excerpt ? (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{source.excerpt}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {bookmarks.length > 0 ? (
            <section data-testid="search-section-bookmarks">
              {sectionTitle('mobile.a3.search.scope.bookmarks')}
              <ul className="space-y-2">
                {bookmarks.map((b) => (
                  <li key={b.item_key} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(b.url, b.title)}
                      className="gn-mobile-touch text-left text-sm font-medium"
                    >
                      {b.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {highlights.length > 0 ? (
            <section data-testid="search-section-highlights">
              {sectionTitle('mobile.a3.search.scope.highlights')}
              <ul className="space-y-2">
                {highlights.map((h) => (
                  <li key={h.id} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(h.article_url, h.article_title)}
                      className="gn-mobile-touch text-left text-sm font-medium"
                    >
                      {h.quote_text}
                    </button>
                    <p className="mt-1 truncate text-xs text-[var(--muted)]">{h.article_title}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {offline.length > 0 ? (
            <section data-testid="search-section-offline">
              {sectionTitle('mobile.a3.search.scope.offline')}
              <ul className="space-y-2">
                {offline.map((article) => (
                  <li key={article.url_hash} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(article.url, article.title)}
                      className="gn-mobile-touch text-left text-sm font-medium"
                    >
                      {article.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {totalCount === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--muted)]">{t('mobile.a3.search.noResults')}</p>
          ) : null}
        </div>
      )}
    </div>
  )
}
