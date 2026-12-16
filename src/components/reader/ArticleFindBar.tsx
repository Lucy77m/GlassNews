import { useEffect, useRef } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'

export interface ArticleFindBarProps {
  query: string
  matchCount: number
  activeIndex: number
  onQueryChange: (next: string) => void
  onNext: () => void
  onPrev: () => void
  onClose: () => void
}

export function ArticleFindBar({
  query,
  matchCount,
  activeIndex,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}: ArticleFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  return (
    <div
      role="search"
      aria-label="文内查找"
      data-article-find-bar=""
      className="gn-find-bar"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <Search size={14} aria-hidden className="shrink-0 text-[var(--ink-subtle)]" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="在当前正文内查找…"
        aria-label="在当前正文内查找"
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
            : '0 处'
          : ''}
      </span>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label="上一处"
        title="上一处 (Shift+Enter)"
        disabled={matchCount === 0}
        onClick={onPrev}
      >
        <ChevronUp size={14} aria-hidden />
      </button>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label="下一处"
        title="下一处 (Enter)"
        disabled={matchCount === 0}
        onClick={onNext}
      >
        <ChevronDown size={14} aria-hidden />
      </button>
      <button
        type="button"
        className="gn-reader-mini-btn"
        aria-label="关闭查找"
        title="关闭 (Esc)"
        onClick={onClose}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
