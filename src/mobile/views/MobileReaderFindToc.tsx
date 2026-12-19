import type { ArticleTocItem } from '@/lib/article-toc'
import { ChevronDown, ChevronUp, List, Search, X } from 'lucide-react'
import type { MobileTranslateFn } from './time-format'

export function MobileReaderFindBar({
  open,
  query,
  hits,
  activeIndex,
  t,
  onQueryChange,
  onPrev,
  onNext,
  onClose,
}: {
  open: boolean
  query: string
  hits: number
  activeIndex: number
  t: MobileTranslateFn
  onQueryChange: (value: string) => void
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}) {
  if (!open) return null
  return (
    <div className="gn-mobile-card flex items-center gap-1.5 p-2" data-testid="reader-find-bar">
      <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      <input
        type="search"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder={t('mobile.a3.reader.findPlaceholder')}
        aria-label={t('mobile.a3.reader.find')}
        className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-2.5 text-xs text-[var(--ink)]"
        data-testid="reader-find-input"
      />
      <span className="shrink-0 text-xs text-[var(--muted)]" data-testid="reader-find-count">
        {query.trim()
          ? hits > 0
            ? t('mobile.a3.reader.findCount', { hits })
            : t('mobile.a3.reader.findNoHits')
          : ''}
      </span>
      {hits > 0 ? (
        <>
          <span className="shrink-0 text-xs text-[var(--muted)]">{activeIndex + 1}</span>
          <button
            type="button"
            onClick={onPrev}
            aria-label={t('mobile.a3.reader.findPrev')}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--ink)]"
            data-testid="reader-find-prev"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label={t('mobile.a3.reader.findNext')}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--ink)]"
            data-testid="reader-find-next"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </>
      ) : null}
      <button
        type="button"
        onClick={onClose}
        aria-label={t('mobile.a3.common.close')}
        className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export function MobileReaderTocDrawer({
  open,
  items,
  t,
  onJump,
  onClose,
}: {
  open: boolean
  items: ArticleTocItem[]
  t: MobileTranslateFn
  onJump: (blockIndex: number) => void
  onClose: () => void
}) {
  if (!open) return null
  return (
    <div
      className="gn-mobile-card space-y-1.5 p-3"
      data-testid="reader-toc-drawer"
      role="region"
      aria-label={t('mobile.a3.reader.toc')}
    >
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
          <List className="h-3.5 w-3.5" />
          {t('mobile.a3.reader.toc')}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('mobile.a3.common.close')}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">{t('mobile.a3.reader.tocEmpty')}</p>
      ) : (
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.id} className={item.level === 3 ? 'pl-3' : ''}>
              <button
                type="button"
                onClick={() => onJump(item.blockIndex)}
                className="gn-mobile-touch w-full rounded-lg px-2 py-1 text-left text-xs text-[var(--ink)] hover:bg-[var(--canvas)]"
                data-testid={`reader-toc-item-${item.blockIndex}`}
              >
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
