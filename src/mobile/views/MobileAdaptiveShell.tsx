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
}

/**
 * Stage A3 D6 — tablet / foldable adaptive shell.
 * < 768px keeps the single-column 4-Tab phone layout; ≥ 768px switches to the
 * broadsheet two-pane layout: 35% list + 65% detail with a 1px vertical rule and
 * a `max-w-[740px]` reading column. Zero WebGL glass hosts anywhere.
 */
export function MobileAdaptiveShell({ list, detail, placeholder }: MobileAdaptiveShellProps) {
  const isWide = useIsWide()
  if (!isWide) {
    return <>{detail ?? list}</>
  }
  return (
    <div className="gn-adaptive-grid" data-testid="mobile-adaptive-wide">
      <aside className="gn-adaptive-list" aria-label="list">
        {list}
      </aside>
      <section className="gn-adaptive-detail" aria-label="detail">
        <div className="gn-adaptive-detail-inner">{detail ?? placeholder}</div>
      </section>
    </div>
  )
}
