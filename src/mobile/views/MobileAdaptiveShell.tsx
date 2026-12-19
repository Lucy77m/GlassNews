import { useEffect, useState, type ReactNode } from 'react'
function useIsWide(): boolean {
  const [isWide, setIsWide] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  )
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = () => setIsWide(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return isWide
}

export interface MobileAdaptiveShellProps {
  /** The primary tab list (hot feed / channels / library / settings). */
  list: ReactNode
  /** The pushed route detail (topic / reader / rumor desk / …), or null on tab root. */
  detail: ReactNode | null
  /** Tablet placeholder shown in the detail rail when no route is pushed. */
  placeholder: ReactNode
  listLabel: string
  detailLabel: string
}

/**
 * Stage A4 W5 — adaptive shell.
 * - Phone < 768px: pushing a route keeps the tab root mounted (CSS-hidden, never unmounted)
 *   so category/sort/unread filters survive the back gesture; the root scroll map restores scroll.
 * - Tablet / foldable >= 768px: broadsheet 35% / 65% two-pane layout where both panes scroll
 *   independently (`overflow-y: auto` in mobile.css). Zero WebGL glass hosts anywhere.
 */
export function MobileAdaptiveShell({ list, detail, placeholder, listLabel, detailLabel }: MobileAdaptiveShellProps) {
  const isWide = useIsWide()
  if (!isWide) {
    return (
      <>
        <div
          className="gn-adaptive-phone-root"
          data-testid="mobile-tab-root"
          data-hidden={detail ? 'true' : 'false'}
          aria-hidden={detail ? true : undefined}
        >
          {list}
        </div>
        {detail ? (
          <div className="gn-adaptive-phone-detail" data-testid="mobile-route-detail">
            {detail}
          </div>
        ) : null}
      </>
    )
  }
  return (
    <div className="gn-adaptive-grid" data-testid="mobile-adaptive-wide">
      <aside className="gn-adaptive-list" aria-label={listLabel} data-testid="adaptive-list-pane">
        {list}
      </aside>
      <section className="gn-adaptive-detail" aria-label={detailLabel} data-testid="adaptive-detail-pane">
        <div className="gn-adaptive-detail-inner">{detail ?? placeholder}</div>
      </section>
    </div>
  )
}
