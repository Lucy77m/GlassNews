import { GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'

type MoreActionsProps = {
  triggerVariant?: 'icon' | 'glass-group-item'
  label: string
  children: ReactNode
  onOpenChange?: (open: boolean) => void
  readerFlow?: boolean
}

export function MoreActions({ label, children, onOpenChange, triggerVariant = 'icon', readerFlow = false }: MoreActionsProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const notifyOpenChange = useEffectEvent((next: boolean) => onOpenChange?.(next))

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (root.current?.contains(event.target as Node)) return
      setOpen(false)
      notifyOpenChange(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function changeOpen(next: boolean) {
    setOpen(next)
    onOpenChange?.(next)
  }

  const button = (
    <button ref={trigger} type="button" aria-label={label} title={label} aria-expanded={open} data-r30-reader-more={readerFlow ? '' : undefined}
      className={triggerVariant === 'icon' ? 'gn-icon-btn size-7' : undefined}
      onClick={() => changeOpen(!open)}>
      <Ellipsis size={17} aria-hidden />
    </button>
  )

  return (
    <div ref={root} className="app-no-drag relative shrink-0" onKeyDown={(event) => {
      if (!open || event.key !== 'Escape') return
      event.stopPropagation()
      changeOpen(false)
      trigger.current?.focus()
    }}>
      {triggerVariant === 'glass-group-item'
        ? <GlassButtonGroupItem asChild className="!px-0 w-7">{button}</GlassButtonGroupItem>
        : button}
      {open && (
        <div role="menu" className="gn-more-actions absolute top-full right-0 z-30 mt-1 min-w-max rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] p-1 shadow-[var(--shadow-card)]"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            changeOpen(false)
            trigger.current?.focus()
          }}
          onClick={(event) => {
            if (!(event.target as Element).closest('button:not(:disabled), a')) return
            changeOpen(false)
            trigger.current?.focus()
          }}>
          {children}
        </div>
      )}
    </div>
  )
}
