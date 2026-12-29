import { onRovingKeyDown, rovingTabIndex } from '@/lib/roving-keys'
import { cn } from '@/lib/utils'

export function ContextTabs<T extends string>({ label, value, items, onChange }: {
  label: string
  value: T
  items: ReadonlyArray<readonly [T, string, (number | string)?]>
  onChange: (value: T) => void
}) {
  return (
    <div role="tablist" aria-label={label} aria-orientation="vertical" onKeyDown={onRovingKeyDown} className="space-y-0.5">
      {items.map(([id, title, count], index) => (
        <button key={id} type="button" role="tab" aria-selected={value === id}
          tabIndex={rovingTabIndex(index, items.findIndex(([item]) => item === value))} onClick={() => onChange(id)}
          className={cn('gn-ui flex h-9 w-full cursor-pointer items-center justify-between rounded-[var(--r-sm)] px-2.5 text-left hover:bg-[var(--surface)]',
            value === id && 'gn-nav-current')}>
          <span className="truncate">{title}</span>
          {Boolean(count) && <span className="gn-meta tabular-nums">{count}</span>}
        </button>
      ))}
    </div>
  )
}
