import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { getPlatformAdapter } from '@/platform'

type SettingRowProps = {
  label: string
  anchor?: string
  description?: string
  modified?: boolean
  onReset?: () => void
  children: ReactNode
}

export function SettingRow({
  label,
  anchor,
  description,
  modified = false,
  onReset,
  children,
}: SettingRowProps) {
  const { t, locale } = useI18n()
  const compact = Boolean(desktopCompactLabels(locale, getPlatformAdapter().desktop?.platform))
  return (
    <div data-settings-anchor={anchor} data-ja-compact-setting={compact || undefined}
      className="gn-settings-row flex flex-col gap-3 overflow-visible border-b border-[var(--rule)] py-4 last:border-b-0 @min-[540px]/settings:flex-row @min-[540px]/settings:flex-wrap @min-[540px]/settings:items-center @min-[540px]/settings:justify-between @min-[540px]/settings:gap-6">
      <div className="gn-settings-row-copy min-w-0 flex-1 @min-[540px]/settings:min-w-[220px]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span data-r29-setting-label="" title={compact ? label : undefined} className="gn-ui min-w-0 font-semibold text-[var(--ink)]">{label}</span>
          {modified && onReset && (
            <EditorialButton
              type="button"
              aria-label={t('settings.restoreDefaultValue', { label })}
              onClick={onReset}
              variant="plain" className="gn-meta min-h-6 rounded-[6px] px-2 py-0.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >{t('common.restoreDefault')}</EditorialButton>
          )}
        </div>
        {description && (
          <p className="gn-caption mt-0.5 leading-[1.55] text-[var(--ink-muted)]">{description}</p>
        )}
      </div>

      <div className="max-w-full shrink-0 overflow-visible">{children}</div>
    </div>
  )
}
