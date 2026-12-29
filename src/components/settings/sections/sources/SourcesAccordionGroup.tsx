import { EditorialButton } from '@/components/common/EditorialButton'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type SourcesGroupId = 'discovery' | 'platforms' | 'sync' | 'health'

type SourcesAccordionGroupProps = {
  groupId: SourcesGroupId
  title: string
  description: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}

/**
 * 无玻璃可折叠分组：仅用原生 hidden 切换可见性，保留子面板状态；
 * 搜索命中时 useSourcesAccordion 先展开对应分组，设置面板再统一定位。
 */
export function SourcesAccordionGroup({
  groupId,
  title,
  description,
  open,
  onToggle,
  children,
}: SourcesAccordionGroupProps) {
  return (
    <section
      aria-label={title}
      data-sources-group={groupId}
      className="overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]"
    >
      <EditorialButton
        type="button"
        aria-expanded={open}
        data-settings-anchor={`sources-group-${groupId}`}
        onClick={onToggle}
        variant="plain" className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left hover:bg-[var(--surface-tint)]"
      >
        <span className="min-w-0">
          <span className="gn-caption block font-semibold text-[var(--ink)]">{title}</span>
          <span className="gn-meta mt-0.5 block text-[var(--ink-muted)]">{description}</span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cn(
            'mt-0.5 shrink-0 text-[var(--ink-subtle)] transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </EditorialButton>
      <div hidden={!open} className="space-y-6 border-t border-[var(--rule)] px-3.5 py-4">
        {children}
      </div>
    </section>
  )
}
