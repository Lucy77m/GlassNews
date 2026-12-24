import type { KeyboardEvent } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TextAreaField, TextField } from '@/components/common/Field'
import { useI18n } from '@/i18n/useI18n'
import { VERIFY_OUTCOMES, type VerifyDraft, type VerifyText } from './LedgerModel'

export function LedgerVerifyForm({ form, onChange, onCancel, onSubmit }: {
  form: VerifyDraft
  onChange: (form: VerifyDraft) => void
  onCancel: () => void
  onSubmit: () => void
}) {
  const { t } = useI18n()
  /** Editing a field clears only its own message. */
  const edit = (field: keyof VerifyText, value: string) =>
    onChange({ ...form, [field]: value, errors: { ...form.errors, [field]: undefined } })
  const moveOutcome = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const delta = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? VERIFY_OUTCOMES.length - 1 : (index + delta + VERIFY_OUTCOMES.length) % VERIFY_OUTCOMES.length
    edit('status', VERIFY_OUTCOMES[next].value)
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }
  return (
    <div role="group" aria-label={t('aiDesk.enterVerificationConclusion')} className="space-y-4 border-b border-[var(--rule)] pb-4">
      <h3 className="gn-ui font-semibold text-[var(--ink)]">{t('aiDesk.enterVerificationConclusion')}</h3>
      <div>
        <p className="gn-meta mb-1 text-[var(--ink-muted)]">{t('aiDesk.actualDirectionDeterminationRequired')}</p>
        <div role="radiogroup" aria-label={t('aiDesk.actualTrendDetermination')} className="grid grid-cols-2 gap-1">
          {VERIFY_OUTCOMES.map((option, index) => {
            const active = form.status === option.value
            return (
              <button key={option.value} type="button" role="radio" aria-checked={active} tabIndex={active ? 0 : -1}
                onKeyDown={(event) => moveOutcome(event, index)} onClick={() => edit('status', option.value)}
                className="gn-view-tab text-left">
                <span aria-hidden className="mr-1.5">{option.glyph}</span>{option.label}
              </button>
            )
          })}
        </div>
        {form.status === 'verified_unclear' && <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.unableToDetermineWillBe')}</p>}
      </div>
      <TextAreaField label={t('aiDesk.reviewInstructionsRequired')} value={form.note} error={form.errors.note}
        onChange={(value) => edit('note', value)} placeholder={t('aiDesk.writeDownTheReasonsWhy')} />
      <TextAreaField label={t('aiDesk.referenceEvidenceLinksOptionalOne')} rows={2} value={form.urls} error={form.errors.urls}
        hint={form.urls.trim() ? undefined : t('aiDesk.itIsRecommendedToAdd')} onChange={(value) => edit('urls', value)} placeholder="https://..." />
      <TextField label={t('aiDesk.factorsNotConsideredOptionalSeparated')} value={form.missed}
        onChange={(value) => edit('missed', value)} placeholder={t('aiDesk.forExampleEarlyDisclosureOf')} />
      <div className="flex justify-end gap-2">
        <EditorialButton size="md" onClick={onCancel}>{t('common.cancel')}</EditorialButton>
        <EditorialButton size="md" variant="primary" onClick={onSubmit}>{t('aiDesk.submitForVerification')}</EditorialButton>
      </div>
    </div>
  )
}
