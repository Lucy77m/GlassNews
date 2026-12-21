import { useCallback, useEffect, useState } from 'react'
import { GripVertical, Pin, Plus, RotateCcw } from 'lucide-react'
import { ContextActions, type ContextAction, type ContextAnchor } from '@/components/common/ContextActions'
import {
  moveNavigationCategoryByStep, reorderNavigationCategory, resetNavigationCategoryOrder,
  resolveSidebarCategoryModel, toggleNavigationCategoryPin,
} from '@/lib/category-preferences'
import { usePointerReorder } from '@/lib/use-pointer-reorder'
import { cn } from '@/lib/utils'
import { isCustomCategoryKey, type ActiveCategoryKey, type CategoryFilter } from '@/lib/workspace-filters'
import type { NavigationSettings } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

export function CategoryNavList({ navigation, active, counts, onSelect, motionOff, compactLabels, onCreate,
  getTopicActions, onMenuOpenChange }: {
  navigation: NavigationSettings
  active: ActiveCategoryKey
  counts: Partial<Record<ActiveCategoryKey, number>>
  onSelect: (id: ActiveCategoryKey) => void
  motionOff: boolean
  compactLabels?: Readonly<Record<CategoryFilter, string>>
  onCreate?: () => void
  getTopicActions?: (id: ActiveCategoryKey) => ContextAction[]
  onMenuOpenChange?: (open: boolean) => void
}) {
  const { t } = useI18n()

  const { pinned, regular, labels } = resolveSidebarCategoryModel(navigation)
  const [menu, setMenu] = useState<{ anchor: ContextAnchor; id: ActiveCategoryKey } | null>(null)
  const closeMenu = useCallback(() => {
    setMenu(null)
    onMenuOpenChange?.(false)
  }, [onMenuOpenChange])
  useEffect(() => () => onMenuOpenChange?.(false), [onMenuOpenChange])
  const update = (fn: (nav: NavigationSettings) => NavigationSettings) =>
    updateSettings((settings) => ({ ...settings, navigation: fn(settings.navigation) }))
  const resetOrder = () => update(resetNavigationCategoryOrder)
  const canReset = pinned.length > 0 ||
    resetNavigationCategoryOrder(navigation).categoryOrder.join(',') !== navigation.categoryOrder.join(',')

  const drag = usePointerReorder((id, target) => update((nav) => reorderNavigationCategory(nav, id, target)))

  function row(id: ActiveCategoryKey, group?: 'pinned' | 'regular') {
    const label = labels.get(id) ?? id
    const builtIn = !isCustomCategoryKey(id)
    const visibleLabel = builtIn ? compactLabels?.[id] ?? label : label
    const count = counts[id] ?? 0
    const selected = id === active
    const isPinned = group === 'pinned'
    const pinLabel = isPinned ? t('common.unpin') : t('common.pinToTop')
    const togglePin = () => update((nav) => toggleNavigationCategoryPin(nav, id))
    return (
      <div key={id} className="gn-category-row group relative" data-reorder-row={group ? id : undefined}
        data-dragging={drag.dragging === id || undefined}
        data-drop-edge={drag.target?.target === id && drag.dragging !== id ? drag.target.edge : undefined}
        onContextMenu={group ? (event) => {
          event.preventDefault()
          const opener = event.currentTarget.querySelector('button')!
          setMenu({ anchor: { x: event.clientX, y: event.clientY, opener }, id })
          onMenuOpenChange?.(true)
        } : undefined}
        onPointerDown={group ? (event) => {
          if (event.pointerType === 'touch' && !(event.target as Element).closest('[data-category-grip]')) return
          if (!(event.target as Element).closest('[data-category-pin]')) drag.start(id, event)
        } : undefined}
        onPointerMove={drag.move} onPointerUp={drag.finish} onPointerCancel={drag.cancel}
        onLostPointerCapture={drag.cancel}>
        <button type="button" data-category-id={id} aria-pressed={selected}
          aria-label={t('common.hotspotsInTotal', { label, count })}
          title={label}
          onClick={() => { if (!drag.consumeClick()) onSelect(id) }}
          onKeyDown={group ? (event) => {
            if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              event.preventDefault()
              const step = event.key === 'ArrowUp' ? -1 : 1
              update((nav) => moveNavigationCategoryByStep(nav, id, step))
            } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault()
              const rect = event.currentTarget.getBoundingClientRect()
              setMenu({ id, anchor: { x: rect.left, y: rect.bottom, opener: event.currentTarget } })
              onMenuOpenChange?.(true)
            }
          } : undefined}
          className={cn('gn-caption flex h-[30px] w-full cursor-pointer items-center justify-between rounded-[var(--r-sm)] px-2.5',
            selected ? 'bg-[var(--accent-tint)] font-semibold text-[var(--accent)]'
              : 'text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]')}>
          <span className="flex min-w-0 flex-1 items-center gap-1">
            {group && <GripVertical data-category-grip="" size={12} className="gn-category-grip" aria-hidden />}
            <span data-r29-category-label={builtIn ? id : undefined} className="min-w-0 truncate whitespace-nowrap">{visibleLabel}</span>
            {isPinned && <Pin size={11} className="shrink-0" aria-hidden />}
          </span>
          <span className={cn('gn-meta shrink-0 px-1.5 text-right tabular-nums', group && 'gn-category-count', compactLabels && 'min-w-8')} aria-hidden>{count}</span>
        </button>
        {group && <button type="button" data-category-pin="" className="gn-category-pin gn-icon-btn size-6"
          aria-label={`${pinLabel}${label}`} title={`${pinLabel}${label}`} onClick={togglePin}><Pin size={13} /></button>}
      </div>
    )
  }

  const menuGroup = menu && (pinned.includes(menu.id as typeof pinned[number]) ? pinned : regular)
  const index = menuGroup?.findIndex((id) => id === menu?.id) ?? -1
  const renderCategoryMenu = () => (
    menu && <ContextActions anchor={menu.anchor} onClose={closeMenu} actions={[
      { label: menuGroup === pinned ? t('common.unpin') : t('common.pinToTop'), run: () => update((nav) => toggleNavigationCategoryPin(nav, menu.id)) },
      { label: t('common.moveUp'), disabled: index <= 0, run: () => update((nav) => moveNavigationCategoryByStep(nav, menu.id, -1)) },
      { label: t('common.moveDown'), disabled: index === (menuGroup?.length ?? 0) - 1, run: () => update((nav) => moveNavigationCategoryByStep(nav, menu.id, 1)) },
      ...(getTopicActions?.(menu.id) ?? []),
      { label: t('common.restoreDefaultOrder'), disabled: !canReset, run: resetOrder },
    ]} />
  )

  const renderCategoryList = () => (
    <div ref={drag.root} className="space-y-0.5" role="group" aria-label={t('common.contentClassificationFiltering')}
      data-motion-off={motionOff || undefined} onPointerMove={(event) => {
        if (!event.buttons && !drag.dragging) drag.cancel()
      }}>
      {row('all')}
      <div data-category-zone="pinned" aria-label={t('common.pinnedCategory')}
        className={cn(pinned.length ? 'space-y-0.5 border-b border-[var(--rule)] pb-0.5' : 'relative h-2',
          drag.dragging && !pinned.length && 'rounded bg-[var(--accent-soft)]',
          drag.target?.group === 'pinned' && !drag.target.target && 'ring-1 ring-[var(--accent)]')}>
        {pinned.map((id) => row(id, 'pinned'))}
      </div>
      <div data-category-zone="regular" aria-label={t('common.generalClassification')} className="min-h-1 space-y-0.5">
        {regular.map((id) => row(id, 'regular'))}
      </div>
    </div>
  )

  return (
    <>
      <div className="gn-meta flex items-center justify-between px-2.5 pb-1 text-[var(--ink-subtle)]">
        <span>{t('common.contentClassification')}</span>
        <span className="flex">
          {canReset && <button type="button" className="gn-icon-btn size-6" aria-label={t('common.restoreDefaultOrder')} title={t('common.restoreDefaultOrder')}
            onClick={resetOrder}><RotateCcw size={13} /></button>}
          {onCreate && <button type="button" className="gn-icon-btn size-6" aria-label={t('modals.createANewCustomTopic')} title={t('modals.createANewCustomTopic')}
            onClick={onCreate}><Plus size={15} /></button>}
        </span>
      </div>
      {renderCategoryList()}
      {renderCategoryMenu()}
    </>
  )
}
