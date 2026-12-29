import { EditorialButton } from '@/components/common/EditorialButton'
import { HelpCircle, Settings } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useAppUpdater } from '@/lib/use-app-updater'
import { cn } from '@/lib/utils'

export function SidebarFooter({
  collapsed, isMac, settingsOpen, onToggleSettings, onOpenHelp,
}: {
  collapsed: boolean
  isMac: boolean
  settingsOpen: boolean
  onToggleSettings: () => void
  onOpenHelp: () => void
}) {
  const { t } = useI18n()
  const { hasUpdateBadge } = useAppUpdater()

  return (
    <div className={cn('flex gap-1 border-t border-[var(--rule)] px-2.5 py-2', collapsed && 'flex-col items-center')}>
      <EditorialButton
        type="button"
        aria-current={settingsOpen ? 'page' : undefined}
        title={collapsed ? t('common.settings', { v0: isMac ? '⌘,' : 'Ctrl+,' }) : undefined}
        onClick={onToggleSettings}
        variant="plain" className={cn(
 'gn-caption relative flex h-[34px] w-full items-center rounded-[var(--r-sm)] border transition-[background-color,border-color,color] duration-150',
 collapsed ? 'justify-center px-0' : 'justify-between px-2.5',
 settingsOpen
 ? 'border-[var(--rule)] bg-[var(--surface)] font-semibold text-[var(--ink)] gn-sidebar-highlight'
 : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
 )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Settings
            size={14}
            className={cn(
              'shrink-0',
              settingsOpen ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
            )}
          />
          <span
            className={cn(
              'overflow-hidden whitespace-nowrap',
              collapsed ? 'max-w-0 opacity-0' : 'max-w-[90px] opacity-100',
            )}
          >
            {t('shell.settings')}
          </span>
        </span>
        {!collapsed && (
          <span className="gn-meta shrink-0 font-normal text-[var(--ink-subtle)] tabular-nums">
            {isMac ? '⌘,' : 'Ctrl+,'}
          </span>
        )}
        {hasUpdateBadge && (
          <span
            data-update-badge="true"
            aria-label={t('common.newVersionFound')}
            className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-[var(--vermilion)]"
          />
        )}
      </EditorialButton>
      <EditorialButton type="button" aria-label={t('common.instructionsAndTerminology')} title={t('common.instructionsAndTerminology')}
        onClick={onOpenHelp} variant="icon" className="size-8 shrink-0">
        <HelpCircle size={14} aria-hidden />
      </EditorialButton>
    </div>
  )
}
