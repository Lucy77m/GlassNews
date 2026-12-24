import type { KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'

export type SegmentedOption<T extends string | number> = {
  value: T
  label: string
  hint?: string
}

type SegmentedControlProps<T extends string | number> = {
  ariaLabel: string
  options: Array<SegmentedOption<T>>
  /** null shows every option unselected. */
  value: T | null
  onChange: (value: T) => void
  onPreviewStart?: (value: T) => void
  onPreviewEnd?: () => void
  compact?: boolean
  disabled?: boolean
}

export function SegmentedControl<T extends string | number>({
  ariaLabel,
  options,
  value,
  onChange,
  onPreviewStart,
  onPreviewEnd,
  compact = false,
  disabled = false,
}: SegmentedControlProps<T>) {
  const activeIdx = options.findIndex((o) => o.value === value)

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = (idx + delta + options.length) % options.length
    const next = options[nextIdx]
    if (next) {
      onChange(next.value)
      const parent = event.currentTarget.parentElement
      const buttons = parent?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      buttons?.[nextIdx]?.focus()
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="relative inline-grid rounded-[var(--r-md)] bg-[var(--segment-track)] p-1 select-none"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {activeIdx >= 0 && <span
        aria-hidden
        className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-[var(--r-sm)] bg-[var(--surface)] shadow-[var(--segment-shadow)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />}
      {options.map((option, idx) => {
        const selected = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            tabIndex={idx === Math.max(0, activeIdx) ? 0 : -1}
            title={option.hint}
            onClick={() => {
              onPreviewEnd?.()
              onChange(option.value)
            }}
            onPointerDown={() => {
              if (!selected) onPreviewStart?.(option.value)
            }}
            onPointerUp={() => onPreviewEnd?.()}
            onPointerLeave={() => onPreviewEnd?.()}
            onPointerCancel={() => onPreviewEnd?.()}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'gn-segment relative z-10 cursor-pointer rounded-[var(--r-sm)] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
              compact ? 'gn-meta px-2.5 py-1' : 'gn-caption px-3 py-1.5',
              selected
                ? 'font-semibold text-[var(--ink)]'
                : 'font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
