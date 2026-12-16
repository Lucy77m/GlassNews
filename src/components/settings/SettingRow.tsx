import type { ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'

type SettingRowProps = {
  label: string
  description?: string
  modified?: boolean
  onReset?: () => void
  children: ReactNode
}

export function SettingRow({
  label,
  description,
  modified = false,
  onReset,
  children,
}: SettingRowProps) {
  const { t } = useI18n()
  
  return (
    <div className="flex flex-col gap-3 overflow-visible border-b border-[var(--rule)] py-4 last:border-b-0 @min-[540px]/settings:flex-row @min-[540px]/settings:items-center @min-[540px]/settings:justify-between @min-[540px]/settings:gap-6">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="gn-ui font-semibold text-[var(--ink)]">{label}</span>
          {modified && onReset && (
            <button
              type="button"
              aria-label={t('settings.restoreDefaultValue', { label })}
              onClick={onReset}
              className="gn-meta min-h-6 cursor-pointer rounded-[6px] px-2 py-0.5 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
            >{t('common.restoreDefault')}</button>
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
