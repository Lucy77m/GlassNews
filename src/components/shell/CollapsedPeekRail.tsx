import { EditorialButton } from '@/components/common/EditorialButton'
import { useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'

export interface CollapsedPeekItem {
  id: string
  title: string
  subtitle?: string
}

type CollapsedPeekRailProps = {
  position?: 'left' | 'right'
  items: CollapsedPeekItem[]
  onOpen?: (item: CollapsedPeekItem) => void
  onOpenInNewTab?: (item: CollapsedPeekItem) => void
}

/**
 * 折叠态独立浮层悬停预览触发条：绝对定位叠层，不占据网格列，
 * 保证折叠时 [data-workspace-rail] 宽度严格为 0px。
 */
export function CollapsedPeekRail({ position = 'left', items, onOpen, onOpenInNewTab }: CollapsedPeekRailProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  const isLeft = position === 'left'
  return (
    <div
      data-collapsed-peek-rail=""
      className={cn(
        'absolute inset-y-0 z-30 flex w-3 items-center',
        isLeft ? 'left-0' : 'right-0',
      )}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <EditorialButton
        type="button"
        aria-label={t('r20.peek.trigger')}
        title={t('r20.peek.trigger')}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        variant="plain" className={cn(
 'h-24 w-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] hover:bg-[var(--accent-soft)]',
 isLeft ? 'ml-0.5' : 'mr-0.5',
 )}
      />
      {open && (
        <dialog
          open
          aria-label={t('r20.peek.title')}
          className={cn(
            'absolute top-2 z-40 m-0 w-72 max-w-[80vw] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-2 shadow-[var(--shadow-popover)]',
            isLeft ? 'left-3' : 'right-3',
          )}
        >
          <p className="gn-caption mb-1 px-1 font-semibold text-[var(--ink-muted)]">{t('r20.peek.title')}</p>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto">
            {items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-2 rounded-[var(--r-sm)] px-1 py-1 hover:bg-[var(--surface-subtle)]">
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer text-left"
                  onClick={() => {
                    onOpen?.(item)
                    setOpen(false)
                  }}
                >
                  <span className="gn-caption block truncate font-medium text-[var(--ink)]">{item.title}</span>
                  {item.subtitle && (
                    <span className="gn-meta block truncate text-[var(--ink-subtle)]">{item.subtitle}</span>
                  )}
                </button>
                {onOpenInNewTab && (
                  <EditorialButton
                    type="button"
                    aria-label={t('r20.peek.openInNewTab')}
                    title={t('r20.peek.openInNewTab')}
                    variant="plain" className="gn-meta shrink-0 border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    onClick={() => {
                      onOpenInNewTab(item)
                      setOpen(false)
                    }}
                  >
                    +
                  </EditorialButton>
                )}
              </li>
            ))}
          </ul>
        </dialog>
      )}
    </div>
  )
}
