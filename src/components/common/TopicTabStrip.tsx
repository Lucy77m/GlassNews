import { useEffect, useRef } from 'react'
import { onRovingKeyDown } from '@/lib/roving-keys'
import type { TopicCluster } from '@/contracts/glassnews'
import { cn } from '@/lib/utils'

type TopicTabStripProps = {
  clusters: TopicCluster[]
  selectedId: string
  onSelect: (id: string) => void
  ariaLabel: string
  panelId: string
}

export function TopicTabStrip({
  clusters,
  selectedId,
  onSelect,
  ariaLabel,
  panelId,
}: TopicTabStripProps) {
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedId])
  if (clusters.length === 0) return null

  return (
    <div
      ref={stripRef}
      className="gn-topic-strip flex gap-1 overflow-x-auto rounded-[10px] bg-[var(--segment-track)] p-1 select-none"
      role="tablist"
      onKeyDown={onRovingKeyDown}
      aria-label={ariaLabel}
    >
      {clusters.map((item, idx) => {
        const selected = item.id === selectedId
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${panelId}-tab-${item.id}`}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            title={item.headline}
            onClick={() => onSelect(item.id)}
            className={cn(
              'gn-caption relative max-w-[300px] min-w-[180px] shrink-0 cursor-pointer truncate rounded-[7px] px-3 py-2 text-left whitespace-nowrap transition-colors duration-150 active:scale-[0.99]',
              selected
                ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                : 'font-medium text-[var(--ink-subtle)] hover:text-[var(--ink)]',
            )}
          >
            <span
              className={cn(
                'gn-meta mr-1.5 hidden tabular-nums min-[1340px]:inline',
                selected ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]',
              )}
            >
              {String(idx + 1).padStart(2, '0')}
            </span>
            <span>{item.headline}</span>
          </button>
        )
      })}
    </div>
  )
}
