import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, GripVertical, LayoutGrid, Star } from 'lucide-react'
import { enabledNewsstandEntries, resolveChannelAccordion, type ChannelDirectoryModel, type ChannelEntry } from '@/lib/channel-directory'
import { cn } from '@/lib/utils'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { usePointerReorder } from '@/lib/use-pointer-reorder'
import { useI18n } from '@/i18n/useI18n'

type DirectoryProps = {
  model: ChannelDirectoryModel
  mode: 'overview' | 'reader'
  active?: ChannelEntry
  globalMode?: boolean
  motionOff?: boolean
  onOpenNewsstand: () => void
  onSelect: (entry: ChannelEntry) => void
  onTogglePin: (entry: ChannelEntry) => void
  onReorderPinned: (key: string, targetKey?: string, edge?: 'before' | 'after') => void
  onManage: () => void
}

/** A channel can sit in two places. The place that was clicked stays chosen only while that channel is open. */
function useCategoryChoice(activeKey?: string) {
  const [choice, setChoice] = useState<string>()
  const [lastActiveKey, setLastActiveKey] = useState(activeKey)
  if (lastActiveKey !== activeKey) {
    setLastActiveKey(activeKey)
    if (choice !== activeKey) setChoice(undefined)
  }
  return [choice, setChoice] as const
}

export function ChannelDirectory({
  model, mode, active, globalMode = false, motionOff = false,
  onOpenNewsstand, onSelect, onTogglePin, onReorderPinned, onManage,
}: DirectoryProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const activeKey = mode === 'reader' ? active?.key : undefined
  const [categoryChoice, setCategoryChoice] = useCategoryChoice(activeKey)
  const activeRowRef = useRef<HTMLButtonElement | null>(null)
  const keyword = query.trim().toLowerCase()
  const searching = keyword.length > 0

  // 手风琴：进入单源时只展开它所在的分类，其余收起并把当前行滚入视野。
  useEffect(() => {
    if (searching) return
    const next = resolveChannelAccordion({
      mode, activeCategory: active?.kind === 'custom_rss' ? undefined : active?.category, searching,
    })
    setOpen(new Set(next))
    if (!next.length) return
    const frame = requestAnimationFrame(() => {
      activeRowRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [mode, active?.key, active?.category, active?.kind, searching])

  const drag = usePointerReorder((key, target) => {
    onReorderPinned(key, target.target, target.edge)
  })

  const matches = (entry: ChannelEntry) =>
    !searching || entry.label.toLowerCase().includes(keyword) ||
    entry.id.includes(keyword) || entry.badgeText.toLowerCase().includes(keyword)

  function channelRow(entry: ChannelEntry, options: { pinnedArea?: boolean } = {}) {
    const pinned = model.pinned.some((item) => item.key === entry.key)
    const preferPinned = pinned && categoryChoice !== entry.key
    const selected = entry.key === activeKey && Boolean(options.pinnedArea) === preferPinned
    return (
      <div
        key={entry.key}
        data-reorder-row={options.pinnedArea ? entry.key : undefined}
        data-dragging={drag.dragging === entry.key || undefined}
        data-drop-edge={drag.target?.target === entry.key && drag.dragging !== entry.key ? drag.target.edge : undefined}
        className={cn('gn-channel-dir-row group relative', options.pinnedArea && 'gn-category-row')}
        onPointerDown={options.pinnedArea ? (event) => {
          if (event.pointerType === 'touch' && !(event.target as Element).closest('[data-channel-grip]')) return
          if ((event.target as Element).closest('[data-channel-pin]')) return
          drag.start(entry.key, event)
        } : undefined}
        onPointerMove={options.pinnedArea ? drag.move : undefined}
        onPointerUp={options.pinnedArea ? drag.finish : undefined}
        onPointerCancel={options.pinnedArea ? drag.cancel : undefined}
        onLostPointerCapture={options.pinnedArea ? drag.cancel : undefined}
      >
        <EditorialButton
          ref={(node) => {
            if (node && selected) activeRowRef.current = node
          }}
          type="button"
          aria-current={selected ? 'true' : undefined}
          title={entry.hasError ? entry.status?.lastError ?? t('common.synchronizationException') : entry.label}
          onClick={() => {
            if (drag.consumeClick()) return
            setCategoryChoice(options.pinnedArea ? undefined : entry.key)
            onSelect(entry)
          }}
          variant="plain" className={cn(
 'flex h-7 w-full items-center gap-2 rounded-[var(--r-sm)] px-2 text-left',
 options.pinnedArea && 'pr-6',
 selected
 ? 'gn-nav-current'
 : 'text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
 )}
        >
          {options.pinnedArea
            ? <GripVertical data-channel-grip="" size={14} aria-hidden className="gn-category-grip shrink-0" />
            : <span aria-hidden className="gn-badge size-[18px] shrink-0">{entry.badgeText}</span>}
          <span className="gn-caption min-w-0 flex-1 truncate">{entry.label}</span>
          {entry.hasError && (
            <span aria-hidden title={entry.status?.lastError ?? t('common.synchronizationException')}
              className="size-1.5 shrink-0 rounded-full bg-[var(--vermilion)]" />
          )}
          <span className="gn-meta shrink-0 tabular-nums text-[var(--ink-subtle)]">{entry.itemCount || ''}</span>
        </EditorialButton>
        {options.pinnedArea && (
          <button type="button" data-channel-pin=""
            aria-label={t('common.unpin2', { label: entry.label })} title={t('common.unpin2', { label: entry.label })}
            onClick={() => onTogglePin(entry)}
            className="gn-category-pin gn-icon-btn absolute top-0.5 right-0 size-6 text-[var(--accent)]">
            <Star size={14} aria-hidden fill="currentColor" />
          </button>
        )}
      </div>
    )
  }

  const pinnedVisible = model.pinned.filter(matches)

  return (
    <section aria-label={t('common.mediaDirectory')} data-motion-off={motionOff || undefined}>
      <div className="mb-2 flex items-center gap-2">
        <input type="search" aria-label={t('common.filterMedia')} placeholder={t('common.filterMedia2')} value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="gn-meta h-7 min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2" />
        <button type="button" onClick={onManage}
          className="gn-meta shrink-0 cursor-pointer text-[var(--accent)] hover:underline">{t('common.manage')}</button>
      </div>

      <EditorialButton type="button" aria-current={mode === 'overview' ? 'page' : undefined}
        onClick={onOpenNewsstand}
        variant="plain" className={cn('gn-caption mb-1 flex h-[30px] w-full items-center gap-2 rounded-[var(--r-sm)] px-2.5',
 mode === 'overview'
 ? 'gn-nav-current'
 : 'text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]')}>
        <LayoutGrid size={14} aria-hidden />
        <span className="truncate">{t('common.newsstandOverview')}</span>
        <span className="gn-meta ml-auto shrink-0 tabular-nums text-[var(--ink-subtle)]">{enabledNewsstandEntries(model).length}</span>
      </EditorialButton>

      <div className="mt-1.5 mb-1 flex items-center justify-between px-2.5">
        <span className="gn-meta font-medium text-[var(--ink-subtle)]">{t('common.commonlyUsedPinned')}</span>
        <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{model.pinned.length}</span>
      </div>
      <div ref={drag.root} className="space-y-0.5" role="group" aria-label={t('common.frequentlyUsedPinnedChannels')}
        onPointerMove={(event) => { if (!event.buttons && !drag.dragging) drag.cancel() }}>
        <div data-category-zone="pinned"
          aria-label={t('common.pinnedChannel')}
          className={cn(pinnedVisible.length
            ? 'space-y-0.5 border-b border-[var(--rule)] pb-1.5'
            : 'border-b border-dashed border-[var(--rule)] px-2.5 pb-2',
          drag.dragging && !pinnedVisible.length && 'rounded bg-[var(--accent-soft)]')}>
          {pinnedVisible.length
            ? pinnedVisible.map((entry) => channelRow(entry, { pinnedArea: true }))
            : (
              <p className="gn-meta text-[var(--ink-subtle)]">
                {searching ? t('common.noMatchingPinnedMedia') : t('common.clickTheStarOnThe')}
              </p>
            )}
        </div>
      </div>

      <div className="mt-2 mb-1 px-2.5">
        <span className="gn-meta font-medium text-[var(--ink-subtle)]">{t('common.browseByCategory')}</span>
      </div>
      <div className="space-y-0.5">
        {model.groups.map(({ category, channels }) => {
          const visible = channels.filter(matches)
          if (!visible.length) return null
          const expanded = searching || open.has(category)
          const cnCount = visible.filter((entry) => entry.region === 'cn').length
          return (
            <div key={category} role="group" aria-label={CATEGORY_LABELS[category]}>
              <EditorialButton type="button" aria-expanded={expanded} disabled={searching}
                onClick={() => {
                  setOpen((current) => new Set(current.has(category) ? [] : [category]))
                }}
                variant="plain" className="gn-meta flex h-7 w-full items-center gap-1 px-2 text-left font-medium text-[var(--ink-muted)] disabled:cursor-default">
                <ChevronRight size={14} aria-hidden className={cn(expanded && 'rotate-90')} />
                <span className="truncate">{CATEGORY_LABELS[category]}</span>
                <span className="tabular-nums text-[var(--ink-subtle)]">· {visible.length}</span>
              </EditorialButton>
              {expanded && (
                <div className="space-y-0.5">
                  {visible.map((entry, index) => (
                    <div key={entry.key}>
                      {globalMode && entry.region === 'global' && index > 0 && visible[index - 1]?.region === 'cn' && (
                        <div aria-hidden className="my-1 border-t border-[var(--rule)]" />
                      )}
                      {channelRow(entry)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {model.customSubscriptions.length > 0 && (
        <>
          <div className="mt-2 mb-1 px-2.5">
            <span className="gn-meta font-medium text-[var(--ink-subtle)]">{t('common.mySubscription')}</span>
          </div>
          <div role="group" aria-label={t('common.mySubscription')} className="space-y-0.5">
            {model.customSubscriptions.filter(matches).map((entry) => channelRow(entry))}
          </div>
        </>
      )}

      {!pinnedVisible.length && !model.groups.some(({ channels }) => channels.some(matches)) &&
        !model.customSubscriptions.some(matches) && (
        <p className="gn-meta px-2 py-1 text-[var(--ink-muted)]">{t('common.noMatchingMedia')}</p>
      )}

      {model.pinned.length > 0 && (
        <p className="gn-meta mt-2 flex items-center gap-1 px-2.5 text-[var(--ink-subtle)]">
          <Star size={14} aria-hidden />{t('common.hoverTheTopRowTo')}</p>
      )}
    </section>
  )
}
