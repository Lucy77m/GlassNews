import { ChevronDown, ChevronUp, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import type { BuiltInCategoryId } from '@/settings/schema'
import { MoreActions } from './MoreActions'

export function SubfilterActions({
  category, expanded, showExpandToggle, toggleExpanded, hidden, onCreate, onRestore,
  onMenuOpenChange, broadAiCount, includeBroadAi, onToggleIncludeBroadAi,
}: {
  category: 'all' | BuiltInCategoryId
  expanded: boolean
  showExpandToggle: boolean
  toggleExpanded: () => void
  hidden: { id: string; label: string }[]
  onCreate: () => void
  onRestore: (id: string) => void
  onMenuOpenChange: (open: boolean) => void
  broadAiCount: number
  includeBroadAi: boolean
  onToggleIncludeBroadAi?: () => void
}) {
  const { t } = useI18n()
  return (
    <>
    {category === 'ai' && onToggleIncludeBroadAi && (
      <button
        type="button"
        aria-pressed={includeBroadAi}
        onClick={onToggleIncludeBroadAi}
        className={cn(
          'gn-meta shrink-0 whitespace-nowrap cursor-pointer rounded-[var(--r-sm)] border px-2 py-1 transition-colors',
          includeBroadAi
            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
            : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
        )}
      >{t('common.includeBroadAiMentions', { count: broadAiCount })}</button>
    )}
    <button type="button" className="gn-caption flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[var(--accent)] hover:bg-[var(--accent-soft)]"
      aria-label={t('common.addCustomTopic')} onClick={onCreate}><Plus size={13} aria-hidden />{t('common.customize')}</button>
    {showExpandToggle && (
      <button type="button" aria-expanded={expanded} title={expanded ? t('common.collapseToSingleLine') : t('common.expandAllTabs')}
        aria-label={expanded ? t('common.collapseToSingleLine') : t('common.expandAllTabs')}
        className={cn('gn-subfilter-arrow', expanded && 'text-[var(--accent)]')}
        onClick={toggleExpanded}>
        {expanded ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
      </button>
    )}
    {hidden.length > 0 && <MoreActions label={t('common.restoreHiddenCategories')} onOpenChange={onMenuOpenChange}>
      {hidden.map(({ id, label }) => <button key={id} type="button" onClick={() => onRestore(id)}>{t('common.recover')}{label}」</button>)}
    </MoreActions>}
    </>
  )
}
