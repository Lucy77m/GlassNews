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
    <div className={cn('flex shrink-0 items-center', collapsed && 'flex-col items-center')}>
      <EditorialButton
        type="button"
        aria-current={settingsOpen ? 'page' : undefined}
        title={t('common.settings', { v0: isMac ? '⌘,' : 'Ctrl+,' })}
        aria-label={t('shell.settings')}
        onClick={onToggleSettings}
        variant="plain" className={cn(
 'gn-caption relative flex size-8 items-center justify-center rounded-[var(--r-sm)] border transition-[background-color,border-color,color] duration-150',
 settingsOpen
 ? 'border-[var(--rule)] bg-[var(--surface)] font-semibold text-[var(--ink)] gn-sidebar-highlight'
 : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
 )}
      >
        <Settings size={14} aria-hidden className={settingsOpen ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'} />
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
