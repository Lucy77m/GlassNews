import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { VERIFY_OUTCOMES, type VerifiedOutcome } from './LedgerModel'

export function LedgerVerifyForm({
  verifyStatus,
  setVerifyStatus,
  verifyNote,
  setVerifyNote,
  verifyUrlsRaw,
  setVerifyUrlsRaw,
  verifyMissedRaw,
  setVerifyMissedRaw,
  verifyError,
  setVerifyError,
  onCancel,
  onSubmit,
}: {
  verifyStatus: VerifiedOutcome
  setVerifyStatus: (status: VerifiedOutcome) => void
  verifyNote: string
  setVerifyNote: (note: string) => void
  verifyUrlsRaw: string
  setVerifyUrlsRaw: (urls: string) => void
  verifyMissedRaw: string
  setVerifyMissedRaw: (missed: string) => void
  verifyError: string | null
  setVerifyError: (error: string | null) => void
  onCancel: () => void
  onSubmit: () => void
}) {
  const { t } = useI18n()
  return (
                  <div className="gn-panel border-[var(--accent-border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
                    <div className="flex items-center justify-between">
                      <h3 className="gn-ui font-semibold text-[var(--ink)]">{t('aiDesk.enterVerificationConclusion')}</h3>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={onCancel}
                      >{t('common.cancel')}</EditorialButton>
                    </div>

                    <div className="mt-3 space-y-3">
                      <div>
                        <div className="gn-meta mb-1.5 font-medium text-[var(--ink-muted)]">{t('aiDesk.actualDirectionDeterminationRequired')}</div>
                        <div
                          role="radiogroup"
                          aria-label={t('aiDesk.actualTrendDetermination')}
                          className="grid grid-cols-2 gap-1.5"
                        >
                          {VERIFY_OUTCOMES.map((opt, index) => {
                            const active = verifyStatus === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                tabIndex={active ? 0 : -1}
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
                                  event.preventDefault()
                                  const delta = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
                                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? VERIFY_OUTCOMES.length - 1 : (index + delta + VERIFY_OUTCOMES.length) % VERIFY_OUTCOMES.length
                                  setVerifyStatus(VERIFY_OUTCOMES[next].value)
                                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
                                }}
                                onClick={() => setVerifyStatus(opt.value)}
                                className={cn(
                                  'gn-caption flex cursor-pointer items-center justify-center gap-1.5 rounded-[var(--r-sm)] border px-2.5 py-1.5 font-medium transition-colors',
                                  active
                                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                    : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                                )}
                              >
                                <span aria-hidden>{opt.glyph}</span>
                                <span>{opt.label}</span>
                              </button>
                            )
                          })}
                        </div>
                        {verifyStatus === 'verified_unclear' && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.unableToDetermineWillBe')}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-note-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.reviewInstructionsRequired')}</label>
                        <textarea
                          id="verify-note-input"
                          rows={3}
                          value={verifyNote}
                          onChange={(e) => {
                            setVerifyNote(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder={t('aiDesk.writeDownTheReasonsWhy')}
                          className="gn-input gn-caption w-full resize-y py-2 leading-[1.55]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="verify-urls-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.referenceEvidenceLinksOptionalOne')}</label>
                        <textarea
                          id="verify-urls-input"
                          rows={2}
                          value={verifyUrlsRaw}
                          onChange={(e) => {
                            setVerifyUrlsRaw(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder="https://..."
                          className="gn-input gn-meta w-full resize-y py-1.5 font-mono"
                        />
                        {!verifyUrlsRaw.trim() && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.itIsRecommendedToAdd')}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-missed-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.factorsNotConsideredOptionalSeparated')}</label>
                        <input
                          id="verify-missed-input"
                          type="text"
                          value={verifyMissedRaw}
                          onChange={(e) => setVerifyMissedRaw(e.target.value)}
                          placeholder={t('aiDesk.forExampleEarlyDisclosureOf')}
                          className="gn-input gn-meta h-8 w-full"
                        />
                      </div>

                      {verifyError && (
                        <div role="alert" className="gn-meta rounded-[var(--r-xs)] bg-[var(--vermilion-soft)] px-2.5 py-1.5 text-[var(--vermilion)]">
                          {verifyError}
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-1">
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          onClick={onCancel}
                        >{t('common.cancel')}</EditorialButton>
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          onClick={onSubmit}
                        >{t('aiDesk.submitForVerification')}</EditorialButton>
                      </div>
                    </div>
                  </div>
  )
}
