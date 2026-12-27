import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { clearLegacyDownweight, enableLegacyDownweight, legacyDownweightRows, type SourceLabelKeys } from '@/settings/source-demotion'
import { updateSettings } from '@/settings/store'

/** 旧版「降权」标记从未生效；逐个确认后才真正影响排序。 */
export function LegacyDownweightNotice({ settings, labelKeys }: { settings: DesktopSettingsV1; labelKeys: SourceLabelKeys }) {
  const { t } = useI18n()
  const rows = legacyDownweightRows(settings, labelKeys)
  if (!rows.length) return null
  return (
    <div data-r35-legacy-downweight="" className="space-y-1.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="gn-meta min-w-0 text-[var(--ink)]">{t('r35.legacyDemote.notice', { count: rows.length })}</p>
        <EditorialButton size="sm" variant="ghost" onClick={() => updateSettings((prev) => clearLegacyDownweight(prev))}>
          {t('r35.legacyDemote.clearAll')}
        </EditorialButton>
      </div>
      <ul className="divide-y divide-[var(--rule)]">
        {rows.map(({ label, key }) => (
          <li key={label} className="flex flex-wrap items-center justify-between gap-1.5 py-1">
            <span className="gn-meta min-w-0 [overflow-wrap:anywhere]">
              {label}{!key && <span className="text-[var(--ink-muted)]"> · {t('r35.legacyDemote.unmatched')}</span>}
            </span>
            <span className="flex gap-1">
              {key && <EditorialButton size="sm" variant="ghost" aria-label={t('r35.legacyDemote.enableNamed', { source: label })}
                onClick={() => updateSettings((prev) => enableLegacyDownweight(prev, label, key))}>{t('r35.legacyDemote.enable')}</EditorialButton>}
              <EditorialButton size="sm" variant="ghost" aria-label={t('r35.legacyDemote.clearNamed', { source: label })}
                onClick={() => updateSettings((prev) => clearLegacyDownweight(prev, label))}>{t('r35.legacyDemote.clear')}</EditorialButton>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
