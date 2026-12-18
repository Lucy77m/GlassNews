import { useCallback, useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { searchMobileLocal, type MobileSearchResults } from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

type SearchScope = 'all' | 'topics' | 'articles' | 'bookmarks' | 'highlights' | 'offline'

const SCOPES: SearchScope[] = ['all', 'topics', 'articles', 'bookmarks', 'highlights', 'offline']
const MAX_HISTORY = 8

interface MobileSearchViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string) => void
}

/**
 * Stage A3 D6 — local search with the last 8 history entries and scope filters
 * (all / topics / articles / bookmarks / highlights / offline). Fully local, zero network.
 */
export function MobileSearchView({ repo, t, onOpenTopic, onOpenReader }: MobileSearchViewProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [results, setResults] = useState<MobileSearchResults | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    if (repo) void repo.getSettings().then((settings) => {
      setHistory(settings.searchHistory.slice(0, MAX_HISTORY))
    })
  }, [repo])

  const runSearch = useCallback(
    async (raw: string) => {
      if (!repo) return
      const trimmed = raw.trim()
      if (!trimmed) return
      setQuery(trimmed)
      setSearched(true)
      const res = await searchMobileLocal(repo, trimmed)
      setResults(res)
      const nextHistory = [trimmed, ...history.filter((h) => h !== trimmed)].slice(0, MAX_HISTORY)
      setHistory(nextHistory)
      await repo.saveSettings({ searchHistory: nextHistory })
    },
    [repo, history],
  )

  const clearHistory = useCallback(async () => {
    if (!repo) return
    setHistory([])
    await repo.saveSettings({ searchHistory: [] })
  }, [repo])

  const topics = scope === 'all' || scope === 'topics' ? results?.topics ?? [] : []
  const sources =
    scope === 'all' || scope === 'articles' || scope === 'bookmarks' ? results?.sources ?? [] : []
  const articles = scope === 'all' || scope === 'articles' || scope === 'offline' ? results?.articles ?? [] : []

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
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] px-3 text-sm font-medium"
        >
          {t('mobile.a3.copilot.ask')}
        </button>
      </div>

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {SCOPES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScope(s)}
            className={cn(
              'gn-mobile-capsule shrink-0 whitespace-nowrap capitalize',
              scope === s && 'border-[var(--ink)] font-semibold',
            )}
          >
            {s}
          </button>
        ))}
      </div>

      {history.length > 0 && !searched ? (
        <div className="gn-mobile-card p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-xs font-semibold">{t('mobile.a3.channels.lastSync')}</p>
            <button
              type="button"
              onClick={() => void clearHistory()}
              aria-label={t('mobile.a3.search.clearHistory')}
              className="inline-flex items-center gap-1 text-xs text-[var(--muted)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {history.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => void runSearch(h)}
                className="gn-mobile-capsule text-xs"
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {searched ? (
        <div className="space-y-3">
          {topics.length > 0 ? (
            <section>
              <p className="mb-1.5 text-xs font-semibold text-[var(--muted)]">topics</p>
              <ul className="space-y-2">
                {topics.map((topic) => (
                  <li key={topic.id} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenTopic(topic.id)}
                      className="text-left text-sm font-medium"
                    >
                      {topic.headline}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {sources.length > 0 ? (
            <section>
              <p className="mb-1.5 text-xs font-semibold text-[var(--muted)]">articles</p>
              <ul className="space-y-2">
                {sources.map((source) => (
                  <li key={source.id} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(source.url, source.title)}
                      className="text-left text-sm font-medium"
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

          {articles.length > 0 ? (
            <section>
              <p className="mb-1.5 text-xs font-semibold text-[var(--muted)]">offline</p>
              <ul className="space-y-2">
                {articles.map((article) => (
                  <li key={article.url_hash} className="gn-mobile-card p-3">
                    <button
                      type="button"
                      onClick={() => onOpenReader(article.url, article.title)}
                      className="text-left text-sm font-medium"
                    >
                      {article.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {topics.length === 0 && sources.length === 0 && articles.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--muted)]">
              {t('mobile.a3.channels.discoverNone')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
