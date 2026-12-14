import type { ReactNode } from 'react'

export function ContentState({ title, children, action, error = false }: {
  title: string
  children?: ReactNode
  action?: ReactNode
  error?: boolean
}) {
  return (
    <section className="gn-content-state" role={error ? 'alert' : 'status'}>
      <h2 className="gn-section-title font-semibold text-[var(--ink)]">{title}</h2>
      {children && <div className="gn-body mt-3 text-[var(--ink-muted)]">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </section>
  )
}
