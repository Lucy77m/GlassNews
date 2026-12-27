import type { InterestRule, InterestStance } from '@/contracts/r35'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import type { EditorialCurationTarget } from '@/lib/editorial-curation-subject'
import { chooseInterest, interestState, type InterestDraft } from '@/lib/interest-actions'
import { useDesktopSettings } from '@/settings/store'
import { EditorialMenuItem } from './EditorialMenuItem'

const LABELS: Record<InterestStance, I18nKey> = { more: 'r35.interest.more', less: 'r35.interest.less' }
const KINDS: Record<InterestRule['kind'], I18nKey> = {
  source: 'r35.interest.source', entity: 'r35.interest.entity', keyword: 'r35.interest.keyword',
}

/** 对这条新闻的来源、实体、关键词选择「想多看 / 少看」。 */
export function EditorialInterestMenu({ target, back, onApply }: {
  target: EditorialCurationTarget; back: () => void; onApply: (run: () => void) => void
}) {
  const { t } = useI18n()
  if (!target.interests) return null
  const { entities, keywords, origin } = target.interests
  const choices: Omit<InterestDraft, 'stance'>[] = [
    ...entities.map((value) => ({ kind: 'entity' as const, value, origin })),
    ...keywords.map((value) => ({ kind: 'keyword' as const, value, origin })),
    ...target.sources.map(({ key, label }) => ({ kind: 'source' as const, value: key, label, origin })),
  ]
  return <div role="group" aria-label={t('r35.interest.menu')}>
    <EditorialMenuItem id="curation-back" onSelect={back}>{t('common.return')}</EditorialMenuItem>
    <p className="gn-curation-menu-hint">{t('r35.interest.hint')}</p>
    {choices.map((choice) => {
      const name = `${t(KINDS[choice.kind])} · ${choice.label ?? choice.value}`
      return <div key={`${choice.kind}:${choice.value}`} role="group" aria-label={name} className="gn-interest-row">
        <p className="gn-meta">{name}</p>
        <InterestItem draft={{ ...choice, stance: 'more' }} onApply={onApply} />
        <InterestItem draft={{ ...choice, stance: 'less' }} onApply={onApply} />
      </div>
    })}
  </div>
}

function InterestItem({ draft, onApply }: { draft: InterestDraft; onApply: (run: () => void) => void }) {
  const { t } = useI18n()
  const { settings } = useDesktopSettings()
  const state = interestState(settings, draft)
  const label = t(LABELS[draft.stance])
  const reason = state === 'present' ? t('r30.curation.already') : state === 'full' ? t('r30.curation.full') : ''
  return <EditorialMenuItem id={`interest-${draft.stance}:${draft.kind}:${draft.value}`} disabled={state !== 'ready'}
    title={`${label} · ${draft.label ?? draft.value}`} onSelect={() => onApply(() => chooseInterest(draft))}>
    {reason ? `${label} · ${reason}` : label}
  </EditorialMenuItem>
}
