import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { MobileReleaseCheckResult } from '@/mobile/engine/update-check-service'
import type { MobileTranslateFn } from './time-format'

const MobileUpdateCheckSheet = lazy(() => import('./MobileUpdateCheckSheet').then(m => ({ default: m.MobileUpdateCheckSheet })))

export function MobileUpdateCheckAction({ t }: { t: MobileTranslateFn }) {
  const [status, setStatus] = useState<MobileReleaseCheckResult | { kind: 'checking' } | null>(null)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => { active.current?.abort() }, [])

  const dismiss = () => {
    active.current?.abort()
    active.current = null
    setStatus(null)
  }

  const check = async () => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setStatus({ kind: 'checking' })
    try {
      const [build, release] = await Promise.all([
        import('@/mobile/native/mobile-build-info'),
        import('@/mobile/engine/update-check-service'),
      ])
      const info = await build.readMobileAppVersion()
      if (!controller.signal.aborted) {
        const outcome = await release.checkMobileRelease(info.versionName, { signal: controller.signal })
        if (!controller.signal.aborted) setStatus(outcome)
      }
    } catch {
      if (!controller.signal.aborted) setStatus({ kind: 'unknown_version' })
    }
  }

  return <>
    <button
      type="button"
      aria-haspopup="dialog"
      className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] px-3 text-start text-sm text-[var(--ink)]"
      onClick={() => void check()}
    >
      {t('mobile.a5.update.check')}
    </button>
    {status && <Suspense fallback={null}><MobileUpdateCheckSheet status={status} t={t} onDismiss={dismiss} /></Suspense>}
  </>
}
