import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '@/i18n/useI18n'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { usePopoverLayer } from '@/lib/use-popover-layer'

export type ContextAction = { label: string; run: () => void; disabled?: boolean }
export type ContextAnchor = { x: number; y: number; opener: HTMLElement }

export function ContextActions({ anchor, actions, onClose }: {
  anchor: ContextAnchor
  actions: ContextAction[]
  onClose: () => void
}) {
  const { t } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef(anchor.opener)
  usePopoverLayer({ open: true, root, trigger, onClose })
  useLayoutEffect(() => {
    const menu = root.current!
    const bounds = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(anchor.x, window.innerWidth - bounds.width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(anchor.y, window.innerHeight - bounds.height - 4))}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    trigger.current = anchor.opener
  }, [anchor])

  return createPortal(
    <div ref={root} role="menu" aria-label={t('common.moreActions')}
      onKeyDown={(event) => {
        onRovingKeyDown(event)
        if (event.key !== 'Tab') return
        onClose()
        anchor.opener.focus({ preventScroll: true })
      }}
      className="gn-more-actions fixed z-[80] rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] p-1 shadow-[var(--shadow-card)]">
      {actions.map(({ label, run, disabled }) => (
        <button key={label} type="button" role="menuitem" disabled={disabled} onClick={() => {
          onClose()
          anchor.opener.focus()
          run()
        }}>{label}</button>
      ))}
    </div>, document.body,
  )
}
