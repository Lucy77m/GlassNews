import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButtonGroupItem } from '@/components/liquid-glass'
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ChevronDown, Ellipsis } from 'lucide-react'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { usePopoverLayer } from '@/lib/use-popover-layer'

type MoreActionsProps = {
  triggerVariant?: 'icon' | 'glass-group-item'
  label: string
  children: ReactNode
  readerFlow?: boolean
  /** Shows the label itself instead of the ellipsis. */
  text?: boolean
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end'
}

/** One line of a menu. `checked` marks one of several choices. */
export function MenuItem({ checked, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { checked?: boolean }) {
  return checked === undefined
    ? <button {...props} type="button" role="menuitem" />
    : <button {...props} type="button" role="menuitemradio" aria-checked={checked} />
}

export function MoreActions({ label, children, triggerVariant = 'icon', readerFlow = false, text = false, align = 'end' }: MoreActionsProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  usePopoverLayer({ open, root, trigger, onClose: () => setOpen(false) })
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true })
  }, [open])

  const button = text ? (
    <EditorialButton ref={trigger} type="button" variant="ghost" icon={<ChevronDown size={14} aria-hidden />}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label}</EditorialButton>
  ) : (
    <EditorialButton ref={trigger} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} data-r30-reader-more={readerFlow ? '' : undefined}
      variant="icon" className={triggerVariant === 'icon' ? ' size-7' : undefined}
      onClick={() => setOpen(!open)}>
      <Ellipsis size={16} aria-hidden />
    </EditorialButton>
  )

  return (
    <div ref={root} className="app-no-drag relative shrink-0">
      {triggerVariant === 'glass-group-item'
        ? <GlassButtonGroupItem asChild className="!px-0 w-7">{button}</GlassButtonGroupItem>
        : button}
      {open && (
        <div role="menu" aria-label={label} className={(align === 'start' ? 'left-0' : 'right-0') + ' gn-more-actions absolute top-full z-30 mt-1 min-w-max rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] p-1 shadow-[var(--shadow-card)]'}
          onKeyDown={(event) => {
            onRovingKeyDown(event)
            // Tab leaves the menu and goes on from the button that opened it.
            if (event.key !== 'Tab') return
            setOpen(false)
            trigger.current?.focus({ preventScroll: true })
          }}
          onClick={(event) => {
            const target = event.target as Element
            if (target.closest('[data-keep-menu-open]')) return
            if (!target.closest('button:not(:disabled), a')) return
            setOpen(false)
            trigger.current?.focus()
          }}>
          {children}
        </div>
      )}
    </div>
  )
}
