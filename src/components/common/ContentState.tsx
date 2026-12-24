import type { ReactNode } from 'react'

export type ContentStateProps = { title: string } & (
  | { kind: 'loading' | 'empty'; children?: ReactNode; action?: ReactNode }
  /** Old content is still on screen, so the reason is required and the next step is optional. */
  | { kind: 'stale'; children: ReactNode; action?: ReactNode }
  /** A failure always says why and what to do next. */
  | { kind: 'error' | 'offline'; children: ReactNode; action: ReactNode }
)

export function ContentState({ title, kind, children, action }: ContentStateProps) {
  return (
    <section className="gn-content-state" data-kind={kind} role={kind === 'error' ? 'alert' : 'status'}
      aria-busy={kind === 'loading' || undefined}>
      <h2 className="gn-section-title font-semibold text-[var(--ink)]">{title}</h2>
      {children && <div className="gn-body mt-3 text-[var(--ink-muted)]">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </section>
  )
}
