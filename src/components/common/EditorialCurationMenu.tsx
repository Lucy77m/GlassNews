import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import {
  applyEditorialCurationRule, getEditorialRuleState, type EditorialRule,
} from '@/lib/editorial-curation'
import type { EditorialCurationTarget, EditorialSourceChoice } from '@/lib/editorial-curation-subject'
import { showToast } from '@/lib/toast-store'
import { useDesktopSettings } from '@/settings/store'
import { EditorialInterestMenu } from './EditorialInterestMenu'
import { EditorialMenuItem } from './EditorialMenuItem'

export type CurationMenuPage = 'interests' | 'keywords' | 'demote-sources' | 'mute-sources'

type RunRule = (rule: EditorialRule) => void
type Props = {
  target: EditorialCurationTarget
  page?: CurationMenuPage
  open: (page: CurationMenuPage) => void
  back: () => void
  onApply: (run: () => void) => void
}

const REASONS: Partial<Record<ReturnType<typeof getEditorialRuleState>, I18nKey>> = {
  present: 'r30.curation.already', blocked: 'r30.curation.conflict', full: 'r30.curation.full',
}

export function EditorialCurationMenu({ target, page, open, back, onApply }: Props) {
  const { t } = useI18n()
  const run: RunRule = (rule) => onApply(() => {
    if (!applyEditorialCurationRule(rule)) showToast({ message: t('r30.curation.notApplied'), tone: 'warning', presentation: 'paper' })
  })
  if (page === 'interests') return <EditorialInterestMenu target={target} back={back} onApply={onApply} />
  if (page === 'keywords') return <KeywordMenu keywords={target.keywords} back={back} run={run} />
  if (page) return <SourceChoiceMenu sources={target.sources} back={back} run={run}
    kind={page === 'demote-sources' ? 'demote' : 'mute'} />
  return <div role="group" aria-label={t('r30.curation.group')}>
    {target.interests && <EditorialMenuItem id="curation-interests" onSelect={() => open('interests')}>{t('r35.interest.menu')}</EditorialMenuItem>}
    {target.exclude && <RuleItem id="curation-remove-category" label={t('r30.curation.exclude')}
      rule={{ kind: 'exclude', ...target.exclude }} run={run} />}
    <SourceAction sources={target.sources} run={run} kind="demote" open={open} />
    <SourceAction sources={target.sources} run={run} kind="mute" open={open} />
    {target.keywords.length > 0 && <EditorialMenuItem id="curation-keywords"
      onSelect={() => open('keywords')}>{t('r30.curation.keywords')}</EditorialMenuItem>}
  </div>
}

function RuleItem({ rule, id, label, run, title }: {
  rule: EditorialRule; id: string; label: string; run: RunRule; title?: string
}) {
  const { t } = useI18n()
  const { settings } = useDesktopSettings()
  const state = getEditorialRuleState(settings, rule)
  const reason = REASONS[state]
  return <EditorialMenuItem id={id} disabled={state !== 'ready'} title={title}
    onSelect={() => run(rule)}>{reason ? label + ' · ' + t(reason) : label}</EditorialMenuItem>
}

function SourceAction({ sources, kind, run, open }: {
  sources: EditorialSourceChoice[]; kind: 'demote' | 'mute'; run: RunRule; open: Props['open']
}) {
  const { t } = useI18n()
  if (sources.length === 0) return null
  const label = t(kind === 'demote' ? 'r30.curation.demote' : 'r30.curation.mute')
  const id = 'curation-' + kind
  if (sources.length === 1) {
    const source = sources[0]!
    return <RuleItem id={id} rule={{ kind, sourceKey: source.key }} label={label}
      title={source.label ?? t('r30.curation.sourceIdentifier', { key: source.key })} run={run} />
  }
  return <EditorialMenuItem id={id} onSelect={() => open(kind === 'demote' ? 'demote-sources' : 'mute-sources')}>
    {label}
  </EditorialMenuItem>
}

function SourceChoiceMenu({ sources, kind, back, run }: {
  sources: EditorialSourceChoice[]; kind: 'demote' | 'mute'; back: () => void; run: RunRule
}) {
  const { t } = useI18n()
  return <div role="group" aria-label={t('r30.curation.chooseSource')}>
    <EditorialMenuItem id="curation-back" onSelect={back}>{t('common.return')}</EditorialMenuItem>
    <p className="gn-curation-menu-hint">{t('r30.curation.chooseSource')}</p>
    {sources.map((source) => {
      const duplicate = source.label && sources.some((other) => other.key !== source.key && source.label === other.label)
      const exact = t('r30.curation.sourceIdentifier', { key: source.key })
      const label = source.label ? source.label + (duplicate ? ' · ' + exact : '') : exact
      return <RuleItem key={source.key} id={'curation-' + kind + '-source'} rule={{ kind, sourceKey: source.key }}
        label={label} run={run} />
    })}
  </div>
}

function KeywordMenu({ keywords, back, run }: { keywords: string[]; back: () => void; run: RunRule }) {
  const { t } = useI18n()
  return <div role="group" aria-label={t('r30.curation.chooseKeyword')}>
    <EditorialMenuItem id="curation-back" onSelect={back}>{t('common.return')}</EditorialMenuItem>
    <p className="gn-curation-menu-hint">{t('r30.curation.chooseKeyword')}</p>
    {keywords.map((keyword) => (
      <div className="gn-curation-keyword-row" role="group" aria-label={keyword} key={keyword}>
        <RuleItem id={'curation-block:' + keyword} label={t('r30.curation.blockWord', { keyword })}
          rule={{ kind: 'block', keyword }} run={run} />
        <RuleItem id={'curation-boost:' + keyword} label={t('r30.curation.boostWord', { keyword })}
          rule={{ kind: 'boost', keyword }} run={run} />
      </div>
    ))}
  </div>
}
