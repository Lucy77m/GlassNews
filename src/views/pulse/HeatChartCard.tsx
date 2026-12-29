import { useState } from 'react'

type Bar = { id: string; tick: string; value: number; label: string; missing?: boolean }

export function HeatChartCard({ bars, peak, heading, label, note, selected, onSelect }: {
  bars: Bar[]
  peak?: string
  heading: string
  label: string
  note: string
  selected?: string
  onSelect?: (id: string) => void
}) {
  const [hover, setHover] = useState<string>()
  const max = Math.max(1, ...bars.map(bar => bar.value))
  const detail = bars.find(bar => bar.id === hover)
  return (
    <section aria-label={label} className="gn-chart gn-feature">
      <h2 className="gn-section-title font-editorial font-semibold">{heading}</h2>
      <ul className="gn-meta tabular-nums">
        {bars.map(bar => {
          const height = bar.missing ? 2 : Math.round(130 * bar.value / max)
          const content = <>
            <span className="gn-bar" style={{ height }} aria-hidden>
              {peak === bar.id && <strong>{bar.value}</strong>}
            </span>
            <span className="gn-tick" aria-hidden>{bar.tick}</span>
          </>
          const focus = {
            title: bar.label, 'aria-label': bar.label,
            onFocus: () => setHover(bar.id), onBlur: () => setHover(undefined),
            onMouseEnter: () => setHover(bar.id), onMouseLeave: () => setHover(undefined),
          }
          return (
            <li key={bar.id} data-peak={bar.id === peak || undefined} data-missing={bar.missing || undefined}>
              {onSelect ? (
                <button type="button" {...focus} aria-pressed={selected === bar.id} onClick={() => onSelect(bar.id)}>
                  {content}
                </button>
              ) : <div {...focus} role="img" tabIndex={0}>{content}</div>}
            </li>
          )
        })}
      </ul>
      <p className="gn-meta text-right text-[var(--ink-muted)]">{detail?.label ?? note}</p>
    </section>
  )
}
