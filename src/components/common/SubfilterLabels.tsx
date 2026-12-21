import type { MouseEvent, KeyboardEvent, RefObject } from 'react'
import type { BuiltInCategoryId, CustomTopicRule } from '@/settings/schema'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import type { SubfilterScrollState } from '@/lib/subfilter-scroll'
import { useI18n } from '@/i18n/useI18n'
import type { ContextAction } from './ContextActions'
import { useSubfilterLabelGesture } from './useSubfilterLabelGesture'

export type SubfilterItem = { id: string; label: string; count: number }
export type SubfilterTopic = { rule: CustomTopicRule; count: number }

type SelectionOptions = (actions: ContextAction[]) => {
  onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
}

function SubfilterLabelButtons({
  category, active, total, items, topics, onHide, getTopicActions, handleSelect, options,
}: {
  category: 'all' | BuiltInCategoryId
  active: string
  total: number
  items: SubfilterItem[]
  topics: SubfilterTopic[]
  onHide: (id: string) => void
  getTopicActions: (id: string) => ContextAction[]
  handleSelect: (id: string, event: MouseEvent<HTMLButtonElement>) => void
  options: SelectionOptions
}) {
  const { t } = useI18n()
  return (
    <>
      <button type="button" aria-pressed={active === 'all'} onClick={(event) => handleSelect('all', event)}>
        {category === 'all' ? t('common.allHotspots') : t('common.all2') + CATEGORY_LABELS[category]} {total}
      </button>
      {topics.map(({ rule, count }) => {
        const id = customCategoryKey(rule.id)
        return <button key={id} type="button" data-subfilter-id={id} aria-pressed={active === id}
          onClick={(event) => handleSelect(id, event)} {...options(getTopicActions(id))}>{rule.label} {count}</button>
      })}
      {items.map(({ id, label, count }) => (
        <button key={id} type="button" data-subfilter-id={id} aria-pressed={active === id} aria-disabled={!count || undefined}
          onClick={(event) => { if (count) handleSelect(id, event) }}
          {...options([{ label: t('common.hide') + label + '」', run: () => onHide(id) }])}>{label} {count}</button>
      ))}

    </>
  )
}

export function SubfilterLabels({
  scrollerId, scrollerRef, scrollState, expanded, setScrollLeft, onSelect, ...labels
}: Omit<Parameters<typeof SubfilterLabelButtons>[0], 'handleSelect'> & {
  scrollerId: string
  scrollerRef: RefObject<HTMLDivElement | null>
  scrollState: SubfilterScrollState
  expanded: boolean
  setScrollLeft: (position: number) => void
  onSelect: (id: string) => void
}) {
  const { draggingLabels, handleSelect, startLabelDrag, moveLabelDrag, endLabelDrag }
    = useSubfilterLabelGesture(expanded, setScrollLeft, onSelect)
  return (
    <div id={scrollerId} ref={scrollerRef} data-expanded={expanded ? 'true' : undefined}
      data-overflow={scrollState.hasOverflow ? 'true' : undefined}
      data-can-scroll-left={scrollState.canScrollLeft ? 'true' : undefined}
      data-can-scroll-right={scrollState.canScrollRight ? 'true' : undefined}
      data-dragging={draggingLabels ? 'true' : undefined}
      className="gn-subfilters gn-no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto"
      onPointerDown={startLabelDrag} onPointerMove={moveLabelDrag}
      onPointerUp={endLabelDrag} onPointerCancel={endLabelDrag} onLostPointerCapture={endLabelDrag}>
      <SubfilterLabelButtons {...labels} handleSelect={handleSelect} />
    </div>

  )
}
