import { useEffect, useRef } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useLayer } from '@/lib/layer-stack'
import { READING_FLOW_ROOT } from '@/lib/reading-flow-keys'

export interface ArticleFindBarProps {
  query: string
  matchCount: number
  activeIndex: number
  focusNonce?: number
  onQueryChange: (next: string) => void
  onNext: () => void
  onPrev: () => void
  onClose: () => void
}

export function ArticleFindBar({
  query,
  matchCount,
  activeIndex,
  focusNonce = 0,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}: ArticleFindBarProps) {
  const { t } = useI18n()

  const inputRef = useRef<HTMLInputElement>(null)
  const closeAndReturnFocus = () => {
    const article =
      inputRef.current?.closest<HTMLElement>(READING_FLOW_ROOT) ??
      inputRef.current?.closest<HTMLElement>('article')
    onClose()
    article?.focus({ preventScroll: true })
  }

  // Matches are marked on the page itself, so the original page keeps showing under the bar.
  useLayer(true, closeAndReturnFocus, { kind: 'inline', covers: false })
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusNonce])

  return (
    <search
      aria-label={t('common.searchWithinTheText')}
      data-article-find-bar=""
      className="gn-find-bar"
    >
      <Search size={14} aria-hidden className="shrink-0 text-[var(--ink-subtle)]" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={t('common.searchWithinTheCurrentText')}
        aria-label={t('common.searchWithinCurrentText')}
        className="gn-find-input"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          if (event.key === 'Enter' && matchCount > 0) {
            event.preventDefault()
            if (event.shiftKey) onPrev()
            else onNext()
          }
        }}
      />
      <span role="status" className="gn-meta shrink-0 tabular-nums text-[var(--ink-subtle)]">
        {query.trim()
          ? matchCount > 0
            ? `${activeIndex + 1} / ${matchCount}`
            : t('common.0Places')
          : ''}
      </span>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label={t('common.previousPlace')}
        title={t('common.previousShiftEnter')}
        disabled={matchCount === 0}
        onClick={onPrev}
      >
        <ChevronUp size={14} aria-hidden />
      </button>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label={t('common.nextPlace')}
        title={t('common.nextEnter')}
        disabled={matchCount === 0}
        onClick={onNext}
      >
        <ChevronDown size={14} aria-hidden />
      </button>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label={t('common.closeSearch')}
        title={t('common.closeEsc')}
        onClick={closeAndReturnFocus}
      >
        <X size={14} aria-hidden />
      </button>
    </search>
  )
}
