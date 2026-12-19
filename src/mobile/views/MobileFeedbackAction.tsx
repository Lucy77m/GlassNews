import { useId, useRef, useState } from 'react'
import { reportMobileFeedback, type MobileFeedbackResult } from '@/mobile/native/mobile-feedback'
import type { MobileTranslateFn } from './time-format'

const RESULT_KEY = {
  opened: 'mobile.a5.feedback.opened',
  copy_failed: 'mobile.a5.feedback.copyFailed',
  open_failed: 'mobile.a5.feedback.openFailed',
  unavailable: 'mobile.a5.feedback.unavailable',
} as const satisfies Record<MobileFeedbackResult, string>

export function MobileFeedbackAction({ t }: { t: MobileTranslateFn }) {
  const descriptionId = useId()
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<MobileFeedbackResult | null>(null)

  async function report() {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setResult(null)
    try {
      setResult(await reportMobileFeedback())
    } catch {
      setResult('unavailable')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-describedby={descriptionId}
        aria-busy={pending}
        disabled={pending}
        onClick={() => void report()}
        className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] px-3 py-2 text-left text-xs font-medium text-[var(--ink)] disabled:opacity-60"
        data-testid="mobile-a5-feedback"
      >
        {t('mobile.a5.feedback.action')}
      </button>
      <p id={descriptionId} className="text-xs text-[var(--muted)]">
        {t('mobile.a5.feedback.description')}
      </p>
      <p role="status" className={pending || result ? 'text-xs text-[var(--ink)]' : 'sr-only'}>
        {pending ? t('mobile.a5.feedback.working') : result ? t(RESULT_KEY[result]) : ''}
      </p>
    </div>
  )
}
