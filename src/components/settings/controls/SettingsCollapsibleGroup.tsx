import { useLayoutEffect, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { settingsGroupForAnchor, type SettingsGroupId } from '../settings-navigation-map'
import type { SettingsFocusAnchor } from '../useSettingsFocusAnchor'

/**
 * 默认折叠的低频设置。首次展开才挂载内容，之后只切换可见性，填到一半的表单不会丢。
 * 搜索或旧入口定位到组内锚点时先展开，再由设置页统一滚动定位。
 */
export function SettingsCollapsibleGroup({ groupId, title, description, focusAnchor, jump, children }: {
  groupId: SettingsGroupId
  title: string
  description: string
  focusAnchor?: SettingsFocusAnchor
  /** 同栏其他内容要求打开本组。 */
  jump?: SettingsFocusAnchor
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  if (open && !mounted) setMounted(true)

  useLayoutEffect(() => {
    if (settingsGroupForAnchor(focusAnchor?.anchor) === groupId) setOpen(true)
  }, [focusAnchor, groupId])
  useLayoutEffect(() => {
    if (jump) setOpen(true)
  }, [jump])

  return (
    <section
      aria-label={title}
      data-settings-group={groupId}
      className="overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]"
    >
      <EditorialButton
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        variant="plain" className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left hover:bg-[var(--surface-tint)]"
      >
        <span className="min-w-0">
          <span className="gn-caption block font-semibold text-[var(--ink)]">{title}</span>
          <span className="gn-meta mt-0.5 block text-[var(--ink-muted)]">{description}</span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cn('mt-0.5 shrink-0 text-[var(--ink-subtle)] transition-transform duration-200', open && 'rotate-180')}
        />
      </EditorialButton>
      {mounted && (
        <div hidden={!open} className="space-y-6 border-t border-[var(--rule)] px-3.5 py-4">
          {children}
        </div>
      )}
    </section>
  )
}
