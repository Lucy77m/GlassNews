import { useId, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ContextActions, type ContextAction } from './ContextActions'
import { SubfilterActions } from './SubfilterActions'
import { SubfilterScrollTrack } from './SubfilterScrollTrack'
import { useSubfilterContext } from './useSubfilterContext'
import { SubfilterLabels, type SubfilterItem, type SubfilterTopic } from './SubfilterLabels'
import { useSubfilterScrollLayout } from './useSubfilterScrollLayout'
import type { BuiltInCategoryId } from '@/settings/schema'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { subfilterPageStep } from '@/lib/subfilter-scroll'
import { useI18n } from '@/i18n/useI18n'



export function SubfilterBar({ category, items, hidden, topics, active, total, onSelect, onCreate,
  onHide, onRestore, getTopicActions, onMenuOpenChange,
  broadAiCount = 0, includeBroadAi = false, onToggleIncludeBroadAi }: {
  category: 'all' | BuiltInCategoryId
  items: SubfilterItem[]
  hidden: { id: string; label: string }[]
  topics: SubfilterTopic[]
  active: string
  total: number
  onSelect: (id: string) => void
  onCreate: () => void
  onHide: (id: string) => void
  onRestore: (id: string) => void
  getTopicActions: (id: string) => ContextAction[]
  onMenuOpenChange: (open: boolean) => void
  broadAiCount?: number
  includeBroadAi?: boolean
  onToggleIncludeBroadAi?: () => void
}) {
  const { t } = useI18n()
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [prevCategory, setPrevCategory] = useState(category)
  if (prevCategory !== category) {
    setPrevCategory(category)
    if (expandedCategory !== null) setExpandedCategory(null)
  }
  const expanded = expandedCategory === category
  const toggleExpanded = () => setExpandedCategory((prev) => (prev === category ? null : category))

  const scrollerId = useId()
  const { scrollerRef, barRef, trackRef, thumb, scrollState, scrollLeftPx, scrollByStep, setScrollLeft }
    = useSubfilterScrollLayout({ expanded, items, topics, hidden, category })
  const { menu, closeMenu, options } = useSubfilterContext(onMenuOpenChange)

  const showRail = !expanded && scrollState.hasOverflow
  const showExpandToggle = scrollState.hasOverflow || expanded

  return (
    <div ref={barRef} role="group" aria-label={category === 'ai' ? t('common.aiCircleCompaniesAndTopic')
      : category === 'culture' ? t('common.entertainmentSegmentationScreening') : CATEGORY_LABELS[category] + t('common.segmentationFilter')}
      className="gn-subfilter-bar mx-4 shrink-0 border-b border-[var(--rule)] py-1.5">
      <div className="flex items-center gap-1">
        {showRail && (
          <button type="button" aria-label={t('common.labelScrollLeft')} title={t('common.scrollTabLeft')} disabled={!scrollState.canScrollLeft}
            className="gn-subfilter-arrow" onClick={() => scrollByStep(-subfilterPageStep(scrollerRef.current?.clientWidth ?? 0))}>
            <ChevronLeft size={13} aria-hidden />
          </button>
        )}
        <SubfilterLabels {...{ scrollerId, scrollerRef, scrollState, expanded, setScrollLeft, onSelect,
          category, active, total, topics, items, onHide, getTopicActions, options }} />
        {showRail && (
          <button type="button" aria-label={t('common.labelScrollRight')} title={t('common.scrollLabelRight')} disabled={!scrollState.canScrollRight}
            className="gn-subfilter-arrow" onClick={() => scrollByStep(subfilterPageStep(scrollerRef.current?.clientWidth ?? 0))}>
            <ChevronRight size={13} aria-hidden />
          </button>
        )}
        <SubfilterActions {...{ category, expanded, showExpandToggle, toggleExpanded, hidden, onCreate, onRestore,
          onMenuOpenChange, broadAiCount, includeBroadAi, onToggleIncludeBroadAi }} />
      </div>
      {showRail && <SubfilterScrollTrack
        {...{ trackRef, scrollerId, thumb, scrollLeftPx, scrollByStep, setScrollLeft }}
        getScrollLeft={() => scrollerRef.current?.scrollLeft ?? 0}
      />}
      {menu && <ContextActions anchor={menu.anchor} actions={menu.actions} onClose={closeMenu} />}
    </div>
  )
}
