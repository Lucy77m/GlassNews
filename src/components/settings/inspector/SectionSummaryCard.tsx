import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import type { DesktopSettingsV1 } from '@/settings/schema'

export const summaryTitles = {
  reading: 'r29.context.readingOverview',
  automation: 'r29.context.automationOverview',
  agent: 'r29.context.agentOverview',
} as const
export type SummarySection = keyof typeof summaryTitles
type Metric = [I18nKey, string]

/** Snapshots only expose feature settings and aggregate counts; never render credential or channel metadata. */
export function SectionSummaryCard({ section, settings }: { section: SummarySection; settings: DesktopSettingsV1 }) {
  const { t } = useI18n()
  const flag = (enabled: boolean) => t(enabled ? 'settings.enabled3' : 'settings.notEnabled')
  const count = (items?: {enabled: boolean}[]) => [items?.filter((item) => item.enabled).length ?? 0, items?.length ?? 0].join(' / ')
  const rows: Metric[] = section === 'reading' ? [
    ['r29.context.history', flag(settings.reading.recordHistory !== false)],
    ['r29.context.original', flag(settings.reading.autoWebViewOnFallback)],
    ['r29.context.links', flag(settings.reading.includeDeepLinkInExports !== false)],
  ] : section === 'automation' ? [
    ['r29.context.rules', count(settings.automation?.rules)],
    ['r29.context.channels', count(settings.automation?.webhooks)],
  ] : [
    ['r29.context.endpoint', flag(settings.agentApi?.enabled === true)],
    ['r29.context.writes', flag(settings.agentApi?.allowWrites === true)],
    ['r29.context.ai', flag(settings.agentApi?.allowAiExecution === true)],
    ['r29.context.push', flag(settings.agentApi?.allowWebhookPush === true)],
  ]
  return <dl className="gn-panel space-y-3 p-4" aria-label={t(summaryTitles[section])}>
    {rows.map(([key, value]) => <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-[var(--rule)] pb-2 last:border-0" key={key}>
      <dt className="gn-caption text-[var(--ink-muted)]">{t(key)}</dt>
      <dd className="gn-caption font-semibold text-[var(--ink)] tabular-nums">{value}</dd>
    </div>)}
  </dl>
}
