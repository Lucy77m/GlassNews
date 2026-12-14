import { cn } from '@/lib/utils'

export function ContextTabs<T extends string>({ label, value, items, onChange }: {
  label: string
  value: T
  items: ReadonlyArray<readonly [T, string, number?]>
  onChange: (value: T) => void
}) {
  return (
    <div role="tablist" aria-label={label} className="space-y-0.5">
      {items.map(([id, title, count]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={cn('gn-caption flex h-8 w-full cursor-pointer items-center justify-between rounded-[var(--r-sm)] px-2.5 text-left hover:bg-[var(--surface)]',
            value === id && 'bg-[var(--accent-tint)] font-semibold text-[var(--accent)]')}>
          {title}
          {Boolean(count) && <span className="gn-meta tabular-nums">{count}</span>}
        </button>
      ))}
    </div>
  )
}
