import { StateLine } from '@/components/common/PaneState'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { ALL_ADAPTER_CATALOG, type DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import type { SettingsFocusAnchor } from '../../useSettingsFocusAnchor'
import {
  clearPersonalRuleGroup,
  personalRuleRows,
  removePersonalRule,
  type PersonalRule,
  type PersonalRuleKind,
} from './personal-curation-rules'

export const PERSONAL_CURATION_RULES_ANCHOR = 'sources-personal-curation'
const GROUPS: readonly { kind: PersonalRuleKind; title: I18nKey }[] = [
  { kind: 'muted', title: 'r30.curationRules.muted' },
  { kind: 'demoted', title: 'r30.curationRules.demoted' },
  { kind: 'by-category', title: 'r30.curationRules.removed' },
  { kind: 'hidden', title: 'r30.curationRules.hidden' },
]
const PAGE_SIZE = 12

function hostLabel(url: string): string {
  try { return new URL(url).hostname } catch { return '' }
}

function useLocalRuleLabels(open: boolean) {
  const [result, setResult] = useState<{ sources: Map<string, string>; topics: Map<string, string>; partial: boolean }>({
    sources: new Map(), topics: new Map(), partial: false,
  })
  useEffect(() => {
    if (!open) return
    let active = true
    const backend = getPlatformAdapter().backend
    void Promise.allSettled([
      Promise.resolve().then(() => backend.listFeeds()),
      Promise.resolve().then(() => backend.listClusters({ offset: 0, limit: 200 })),
    ]).then(([feeds, topics]) => {
      if (!active) return
      setResult({
        sources: new Map(feeds.status === 'fulfilled'
          ? feeds.value.map((entry) => ['feed:' + entry.id, entry.title?.trim() || hostLabel(entry.url)])
          : []),
        topics: new Map(topics.status === 'fulfilled' ? topics.value.map(({ id, headline }) => [id, headline]) : []),
        partial: feeds.status !== 'fulfilled' || topics.status !== 'fulfilled',
      })
    })
    return () => { active = false }
  }, [open])
  return result
}

export function PersonalCurationRulesPanel({ settings, statuses, focusAnchor }: {
  settings: DesktopSettingsV1
  statuses: readonly SourceAdapterStatus[]
  focusAnchor?: SettingsFocusAnchor
}) {
  const { t } = useI18n()
  const sectionId = useId()
  const [manualOpen, setManualOpen] = useState(false)
  const [dismissedRequest, setDismissedRequest] = useState<SettingsFocusAnchor>()
  const requested = focusAnchor?.anchor === PERSONAL_CURATION_RULES_ANCHOR && focusAnchor !== dismissedRequest
  const open = manualOpen || requested
  const data = useLocalRuleLabels(open)
  function describe(rule: PersonalRule): string {
    const suffix = rule.id.split(':').at(-1)?.slice(-14) || rule.id
    if (rule.kind === 'muted' || rule.kind === 'demoted') {
      const direct = data.sources.get(rule.id)
      if (direct) return direct
      if (rule.id.startsWith('adapter:')) {
        const id = rule.id.slice('adapter:'.length)
        const current = statuses.find((source) => source.adapterId === id)?.label
        const preset = ALL_ADAPTER_CATALOG.find((source) => source.id === id)?.label
        if (current || preset) return current || preset || suffix
      }
      return t('r30.curationRules.sourceFallback', { id: suffix })
    }
    const headline = data.topics.get(rule.id) || t('r30.curationRules.topicFallback', { id: suffix })
    if (rule.kind !== 'by-category') return headline
    const custom = settings.navigation.customTopics.find((row) => 'custom:' + row.id === rule.category)
    const category = custom?.label || (Object.hasOwn(CATEGORY_LABELS, rule.category)
      ? CATEGORY_LABELS[rule.category as keyof typeof CATEGORY_LABELS] : t('r30.curationRules.categoryFallback'))
    return t('r30.curationRules.categoryItem', { category, headline })
  }
  return (
    <section data-settings-anchor={PERSONAL_CURATION_RULES_ANCHOR} aria-labelledby={sectionId + '-title'}
      className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]" data-r30-personal-curation="">
      <EditorialButton type="button" id={sectionId + '-title'} aria-expanded={open} aria-controls={sectionId + '-body'}
        onClick={() => {
          if (open) setDismissedRequest(focusAnchor)
          setManualOpen(!open)
        }} variant="plain" className="gn-ui flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-[var(--ink)]">
        {t('r30.curationRules.title')}
        <ChevronDown size={16} aria-hidden />
      </EditorialButton>
      <div id={sectionId + '-body'} hidden={!open} className="space-y-4 border-t border-[var(--rule)] px-4 py-3">
        {open && <>
        <p className="gn-caption text-[var(--ink-muted)]">{t('r30.curationRules.description')}</p>
        {data.partial && <p role="status" className="gn-caption text-[var(--ink-muted)]">{t('r30.curationRules.partial')}</p>}
        {GROUPS.map(({ kind, title }) =>
          <RuleGroup key={kind} kind={kind} title={title} rows={personalRuleRows(settings, kind)} describe={describe} />)}
        </>}
      </div>
    </section>
  )
}

function RuleGroup({ kind, title, rows, describe }: {
  kind: PersonalRuleKind
  title: I18nKey
  rows: PersonalRule[]
  describe: (rule: PersonalRule) => string
}) {
  const { t } = useI18n()
  const heading = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const focusHeading = () => headingRef.current?.focus({ preventScroll: true })
  return (
    <section aria-labelledby={heading} data-r30-curation-kind={kind} className="space-y-1 rounded-[var(--r-md)] border border-[var(--rule)] p-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 id={heading} ref={headingRef} tabIndex={-1} className="gn-caption min-w-0 font-semibold">{t(title)} · {rows.length}</h3>
        {rows.length > 0 && <EditorialButton type="button" variant="ghost" size="sm" data-r30-curation-clear=""
          aria-label={t('r30.curationRules.clearGroupNamed', { group: t(title) })}
          onClick={() => { updateSettings((prev) => clearPersonalRuleGroup(prev, kind)); focusHeading() }}>{t('r30.curationRules.clearGroup')}</EditorialButton>}
      </div>
      {rows.length === 0 ? <StateLine kind="empty" title={t('r30.curationRules.empty')} /> :
        <ul className="divide-y divide-[var(--rule)]">{rows.slice(0, limit).map((rule) => {
          const label = describe(rule)
          return (
            <li key={rule.kind === 'by-category' ? rule.category + ':' + rule.id : rule.id}
              className="flex flex-wrap items-center justify-between gap-1.5 py-1">
              <span className="gn-meta min-w-0 [overflow-wrap:anywhere]">{label}</span>
              <EditorialButton type="button" variant="ghost" size="sm" data-r30-curation-restore=""
                aria-label={t('r30.curationRules.restoreNamed', { name: label })}
                onClick={() => { updateSettings((prev) => removePersonalRule(prev, rule)); focusHeading() }}>{t('r30.curationRules.restore')}</EditorialButton>
            </li>
          )
        })}</ul>}
      {rows.length > limit && <EditorialButton type="button" variant="ghost" size="sm"
        onClick={() => setLimit((n) => n + PAGE_SIZE)}>{t('r30.curationRules.more')}</EditorialButton>}
    </section>
  )
}
