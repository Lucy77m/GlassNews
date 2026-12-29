import { GlassCapsule } from '@/components/common/GlassCapsule'
import { memo } from 'react'
import { GlassButtonGroupItem } from '@/components/liquid-glass'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { GlassNewsMark } from './GlassNewsMark'
import { GlassNewsWordmark } from './GlassNewsWordmark'
import { SidebarFooter } from './SidebarFooter'
import { SidebarNavigation, type SidebarNavigationProps } from './SidebarNavigation'
import { SidebarSourceStatus, type SidebarSourceStatusProps } from './SidebarSourceStatus'

export type { CategoryFilter, ViewId } from '@/lib/workspace-filters'

type SidebarProps = SidebarNavigationProps & SidebarSourceStatusProps & {
  onToggleCollapse: () => void
  onOpenHelp: () => void
  onOpenDiagnostics?: () => void
  onToggleSettings: () => void
}

function SidebarPaneIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className="shrink-0 overflow-visible"
    >
      <rect
        x="1.75"
        y="2.75"
        width="12.5"
        height="10.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <line
        x1="5.75"
        y1="2.75"
        x2="5.75"
        y2="13.25"
        stroke="currentColor"
        strokeWidth="1.3"
        style={{
          transform: collapsed ? 'translateX(-1.75px)' : 'translateX(0px)',
          opacity: collapsed ? 0.5 : 1,
        }}
      />
      <rect
        x="2.6"
        y="3.6"
        width="2.4"
        height="8.8"
        rx="0.9"
        fill="currentColor"
        style={{
          transform: collapsed ? 'translateX(-2px) scaleX(0.4)' : 'translateX(0px) scaleX(1)',
          transformOrigin: '2.6px 8px',
          opacity: collapsed ? 0 : 0.24,
        }}
      />
    </svg>
  )
}

function SidebarHeader({ collapsed, onToggleCollapse, isMac }: {
  collapsed: boolean
  onToggleCollapse: () => void
  isMac: boolean
}) {
  const { t } = useI18n()
  const toggleLabel = collapsed ? t('common.expandNavigationSidebar') : t('common.collapseNavigationSidebar')
  const toggleTitle = t(collapsed ? 'common.expandSidebar' : 'common.collapseSidebar', { v0: isMac ? '⌘\\' : 'Ctrl+\\' })
  const fullHeaderSpacing = isMac ? 'justify-between pr-2 pl-[72px]' : 'justify-between px-3.5'
  return (
    <div
      data-brand-traffic-lights={isMac && !collapsed || undefined}
      className={cn(
        'app-drag-region flex h-[44px] shrink-0 items-center',
        collapsed ? 'justify-center px-2' : fullHeaderSpacing,
      )}
    >
      <div
        className={cn(
          'flex items-center overflow-hidden whitespace-nowrap',
          isMac ? 'gap-1' : 'gap-2',
          collapsed ? 'max-w-0 opacity-0 pointer-events-none' : 'max-w-[140px] opacity-100',
        )}
        aria-hidden={collapsed || undefined}
      >
        <GlassNewsMark />
        <GlassNewsWordmark />
      </div>

      <GlassCapsule className="app-no-drag gn-tinted-capsule" material="tinted" size="sm" tint={0.48} tempo="quick"
        aria-label={t('common.navigationSidebarControl')}>
        <GlassButtonGroupItem
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleTitle}
          className="!px-0 w-7"
        >
          <SidebarPaneIcon collapsed={collapsed} />
        </GlassButtonGroupItem>
      </GlassCapsule>
    </div>
  )
}

export const Sidebar = memo(function Sidebar(props: SidebarProps) {
  const { collapsed, onToggleCollapse, onToggleSettings, onOpenHelp, settingsOpen } = props
  const { t } = useI18n()
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

  return (
    <aside
      aria-label={t('common.mainWorkspaceNavigation')}
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-[var(--rule)] bg-[var(--sidebar)] text-[var(--ink)] select-none overflow-hidden',
        collapsed ? 'w-[56px]' : 'w-[220px]',
      )}
    >
      <SidebarHeader {...{ collapsed, onToggleCollapse, isMac }} />

      <SidebarNavigation {...props} isMac={isMac} />

      <div data-sidebar-footer="" className={cn(
        'flex shrink-0 items-center gap-1 border-t border-[var(--rule)] px-2 py-1.5',
        collapsed ? 'flex-col' : 'flex-wrap justify-between',
      )}>
        <SidebarFooter {...{ collapsed, isMac, settingsOpen, onToggleSettings, onOpenHelp }} />
        <SidebarSourceStatus {...props} />
      </div>
    </aside>
  )
})
