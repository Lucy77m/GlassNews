import { useEffect, useRef } from 'react'
import { ListTree, X } from 'lucide-react'
import type { ArticleTocItem } from '@/lib/article-toc'
import { useI18n } from '@/i18n/useI18n'

export interface ArticleTocPopoverProps {
  items: ArticleTocItem[]
  activeBlockIndex?: number
  onSelect: (item: ArticleTocItem) => void
  onClose: () => void
}

export function ArticleTocPopover({
  items,
  activeBlockIndex,
  onSelect,
  onClose,
}: ArticleTocPopoverProps) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  return (
    <dialog
      open
      ref={ref}
      aria-label={t('common.articleDirectory')}
      data-article-toc-popover=""
      className="gn-toc-popover m-0 max-w-none"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 gn-caption font-semibold text-[var(--ink)]">
          <ListTree size={14} aria-hidden />{t('common.articleDirectory2')}{items.length})
        </span>
        <button
          type="button"
          className="gn-reader-mini-btn"
          aria-label={t('common.closeDirectory')}
          onClick={onClose}
        >
          <X size={13} aria-hidden />
        </button>
      </div>

      <nav aria-label={t('common.sectionNavigation')} className="max-h-72 overflow-y-auto py-1.5">
        {items.length === 0 ? (
          <p className="gn-meta px-3 py-2 text-[var(--ink-subtle)]">{t('common.thisArticleDoesNotHave')}</p>
        ) : (
          <ul>
            {items.map((item) => {
              const active = activeBlockIndex === item.blockIndex
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={active ? 'location' : undefined}
                    className="gn-toc-item"
                    data-level={item.level}
                    data-active={active ? 'true' : undefined}
                    onClick={() => {
                      onSelect(item)
                      onClose()
                    }}
                  >
                    <span className="truncate">{item.text}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </nav>
    </dialog>
  )
}
