import { onRovingKeyDown, rovingTabIndex } from '@/lib/roving-keys'
import { cn } from '@/lib/utils'

export type SegmentedOption<T extends string | number> = {
  value: T
  label: string
  hint?: string
  scopeId?: string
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

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onRovingKeyDown}
      className="gn-segment relative inline-grid gap-0 rounded-[var(--r-md)] bg-[var(--segment-track)] p-1 select-none"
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
            data-copilot-scope={option.scopeId}
            aria-checked={selected}
            disabled={disabled}
            tabIndex={rovingTabIndex(idx, activeIdx)}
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
            className={cn(
              'gn-segment-btn relative z-10 cursor-pointer rounded-[var(--r-sm)] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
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
