import { GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group'
import { useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { usePopoverLayer } from '@/lib/use-popover-layer'

type MoreActionsProps = {
  triggerVariant?: 'icon' | 'glass-group-item'
  label: string
  children: ReactNode
  readerFlow?: boolean
}

export function MoreActions({ label, children, triggerVariant = 'icon', readerFlow = false }: MoreActionsProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  usePopoverLayer({ open, root, trigger, onClose: () => setOpen(false) })

  const button = (
    <button ref={trigger} type="button" aria-label={label} title={label} aria-expanded={open} data-r30-reader-more={readerFlow ? '' : undefined}
      className={triggerVariant === 'icon' ? 'gn-icon-btn size-7' : undefined}
      onClick={() => setOpen(!open)}>
      <Ellipsis size={16} aria-hidden />
    </button>
  )

  return (
    <div ref={root} className="app-no-drag relative shrink-0">
      {triggerVariant === 'glass-group-item'
        ? <GlassButtonGroupItem asChild className="!px-0 w-7">{button}</GlassButtonGroupItem>
        : button}
      {open && (
        <div role="menu" className="gn-more-actions absolute top-full right-0 z-30 mt-1 min-w-max rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] p-1 shadow-[var(--shadow-card)]"
          onClick={(event) => {
            if (!(event.target as Element).closest('button:not(:disabled), a')) return
            setOpen(false)
            trigger.current?.focus()
          }}>
          {children}
        </div>
      )}
    </div>
  )
}
