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
      <ul className="gn-meta tabular-nums" data-wells={onSelect && ''}>
        {bars.map(bar => {
          // A day without a record is an empty well, so one lone day does not lean on the edge.
          const height = bar.missing ? (onSelect ? 130 : 2) : Math.round(130 * bar.value / max)
          const content = <>
            {peak === bar.id && <strong aria-hidden>{bar.value}</strong>}
            <span className="gn-bar" style={{ height }} aria-hidden />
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
                <button type="button" className="gn-bar-day" {...focus} aria-pressed={selected === bar.id} onClick={() => onSelect(bar.id)}>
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
