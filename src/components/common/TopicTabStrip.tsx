import { useEffect, useRef, type KeyboardEvent } from 'react'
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

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || event.nativeEvent.isComposing) return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = event.key === 'Home' ? 0 : event.key === 'End' ? clusters.length - 1 : (idx + delta + clusters.length) % clusters.length
    const next = clusters[nextIdx]
    if (next) {
      onSelect(next.id)
      const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      tabs?.[nextIdx]?.focus()
    }
  }

  return (
    <div
      ref={stripRef}
      className="gn-topic-strip flex gap-1 overflow-x-auto rounded-[10px] bg-[var(--segment-track)] p-1 select-none"
      role="tablist"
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
            onKeyDown={(e) => handleKeyDown(e, idx)}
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
