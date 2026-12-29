import { StateLine } from '@/components/common/PaneState'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { InterestRule } from '@/contracts/r35'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { requestConfirm } from '@/lib/confirm-store'
import { clearInterests, dropInterest, setInterestsPaused } from '@/lib/interest-actions'
import { interestKey, MAX_INTERESTS } from '@/lib/interests'
import { getR35Bridge } from '@/platform/r35-bridge'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import type { SettingsFocusAnchor } from '../../useSettingsFocusAnchor'

export const INTEREST_RULES_ANCHOR = 'sources-interests'
const PAGE_SIZE = 12
const NO_RULES: InterestRule[] = []
const KINDS: Record<InterestRule['kind'], I18nKey> = {
  source: 'r35.interest.source', entity: 'r35.interest.entity', keyword: 'r35.interest.keyword',
}

type Impact = { rules: InterestRule[]; counts?: Map<string, number> }

/** 每条偏好最近 7 天命中的本机话题数。读取失败时 `counts` 为空，不显示 0。 */
function useInterestImpact(rules: InterestRule[], open: boolean): Impact | null {
  const [impact, setImpact] = useState<Impact | null>(null)
  useEffect(() => {
    if (!open || !rules.length) return
    let active = true
    const load = getR35Bridge()?.countInterests(rules) ?? Promise.resolve(null)
    void load.catch(() => null).then((result) => {
      if (active) setImpact({ rules, counts: result ? new Map(rules.map((rule, index) => [interestKey(rule), result.counts[index] ?? 0])) : undefined })
    })
    return () => { active = false }
  }, [rules, open])
  return impact?.rules === rules ? impact : null
}

/** 集中管理「想多看 / 少看」：来历、时间、影响数、单条撤销、暂停与清空。 */
export function InterestRulesPanel({ settings, focusAnchor }: { settings: DesktopSettingsV1; focusAnchor?: SettingsFocusAnchor }) {
  const { t } = useI18n()
  const id = useId()
  const heading = useRef<HTMLParagraphElement>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [dismissedRequest, setDismissedRequest] = useState<SettingsFocusAnchor>()
  const [limit, setLimit] = useState(PAGE_SIZE)
  const open = manualOpen || (focusAnchor?.anchor === INTEREST_RULES_ANCHOR && focusAnchor !== dismissedRequest)
  const rules = settings.reading.interests ?? NO_RULES
  const paused = settings.reading.interestsPaused === true
  const impact = useInterestImpact(rules, open)

  const change = (next: (settings: DesktopSettingsV1) => DesktopSettingsV1) => {
    updateSettings(next)
    heading.current?.focus({ preventScroll: true })
  }
  const clear = async () => {
    if (await requestConfirm({
      title: t('r35.interest.clearTitle', { count: rules.length }), body: t('r35.interest.clearBody'),
      confirmLabel: t('r35.interest.clear'), danger: true,
    })) change(clearInterests)
  }

  return (
    <section data-settings-anchor={INTEREST_RULES_ANCHOR} data-testid="interest-rules" aria-labelledby={`${id}-title`}
      className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]">
      <EditorialButton type="button" id={`${id}-title`} aria-expanded={open} aria-controls={`${id}-body`}
        onClick={() => { if (open) setDismissedRequest(focusAnchor); setManualOpen(!open) }}
        variant="plain" className="gn-ui flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-[var(--ink)]">
        {t('r35.interest.title')}
        <ChevronDown size={16} aria-hidden />
      </EditorialButton>
      <div id={`${id}-body`} hidden={!open} className="space-y-3 border-t border-[var(--rule)] px-4 py-3">
        {open && <>
          <p className="gn-caption text-[var(--ink-muted)]">{t('r35.interest.description')}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p ref={heading} tabIndex={-1} className="gn-caption font-semibold text-[var(--ink)]">{t('r35.interest.count', { count: rules.length, max: MAX_INTERESTS })}</p>
            <div className="flex items-center gap-3">
              <span className="gn-caption text-[var(--ink-muted)]">{t('r35.interest.pause')}</span>
              <EditorialToggle ariaLabel={t('r35.interest.pause')} checked={paused} onChange={(next) => updateSettings((prev) => setInterestsPaused(prev, next))} />
              {rules.length > 0 && <EditorialButton variant="ghost" size="sm" onClick={() => void clear()}>{t('r35.interest.clear')}</EditorialButton>}
            </div>
          </div>
          {rules.length === 0 ? <StateLine kind="empty" title={t('r35.interest.empty')} /> : (
            <ul className="divide-y divide-[var(--rule)]">
              {[...rules].reverse().slice(0, limit).map((rule) => <InterestRow key={interestKey(rule)} rule={rule} impact={impact}
                onRemove={() => change((prev) => dropInterest(prev, rule))} />)}
            </ul>
          )}
          {rules.length > limit && <EditorialButton variant="ghost" size="sm" onClick={() => setLimit((count) => count + PAGE_SIZE)}>{t('r30.curationRules.more')}</EditorialButton>}
        </>}
      </div>
    </section>
  )
}

function InterestRow({ rule, impact, onRemove }: { rule: InterestRule; impact: Impact | null; onRemove: () => void }) {
  const { t, locale } = useI18n()
  const name = rule.label ?? rule.value
  const count = impact?.counts?.get(interestKey(rule))
  const added = Date.parse(rule.createdAt)
  const facts = [
    impact && (count === undefined ? t('r35.interest.impactFailed') : t('r35.interest.impact', { count })),
    added > 0 && t('r35.interest.addedAt', { date: new Date(added).toLocaleDateString(locale) }),
    rule.origin && t('r35.interest.origin', { title: rule.origin }),
  ].filter(Boolean)
  return (
    <li data-interest={interestKey(rule)} className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="gn-ui text-[var(--ink)] [overflow-wrap:anywhere]">
          {t(rule.stance === 'more' ? 'r35.interest.more' : 'r35.interest.less')} · {name}
          <span className="gn-meta text-[var(--ink-muted)]"> {t(KINDS[rule.kind])}</span>
        </p>
        <p className="gn-meta mt-0.5 text-[var(--ink-muted)] [overflow-wrap:anywhere]">{facts.join(' · ')}</p>
      </div>
      <EditorialButton variant="ghost" size="sm" className="shrink-0" aria-label={t('r35.interest.removeNamed', { name })} onClick={onRemove}>{t('r35.interest.remove')}</EditorialButton>
    </li>
  )
}
