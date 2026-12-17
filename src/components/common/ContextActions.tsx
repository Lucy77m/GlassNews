import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '@/i18n/useI18n'

export type ContextAction = { label: string; run: () => void; disabled?: boolean }
export type ContextAnchor = { x: number; y: number; opener: HTMLElement }

export function ContextActions({ anchor, actions, onClose }: {
  anchor: ContextAnchor
  actions: ContextAction[]
  onClose: () => void
}) {
  const { t } = useI18n()
  
  const root = useRef<HTMLDivElement>(null)
  const closeMenu = useEffectEvent(() => onClose())
  useLayoutEffect(() => {
    const menu = root.current!
    const bounds = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(anchor.x, window.innerWidth - bounds.width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(anchor.y, window.innerHeight - bounds.height - 4))}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    function outside(event: PointerEvent) {
      if (!menu.contains(event.target as Node)) closeMenu()
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closeMenu()
      anchor.opener.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [anchor])

  return createPortal(
    <div ref={root} role="group" aria-label={t('common.moreActions')}
      className="gn-more-actions fixed z-[80] rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] p-1 shadow-[var(--shadow-card)]">
      {actions.map(({ label, run, disabled }) => (
        <button key={label} type="button" disabled={disabled} onClick={() => {
          onClose()
          anchor.opener.focus()
          run()
        }}>{label}</button>
      ))}
    </div>, document.body,
  )
}
