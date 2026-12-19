import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { getMobileRuntimeKind } from '@/mobile/bootstrap-platform'
import { readMobileBuildInfo } from '@/mobile/native/mobile-build-info'
import { MobileOfflineLicenses } from './about/MobileOfflineLicenses'
import type { MobileTranslateFn } from './time-format'

type BuildInfo = Awaited<ReturnType<typeof readMobileBuildInfo>>

export function MobileAboutView({ t }: { t: MobileTranslateFn }) {
  const [build, setBuild] = useState<BuildInfo | null>(null)
  const [pending, setPending] = useState(true)
  const isWeb = getMobileRuntimeKind() === 'mobile-web'
  useEffect(() => {
    let mounted = true
    void readMobileBuildInfo().then(
      info => { if (mounted) { setBuild(info); setPending(false) } },
      () => { if (mounted) setPending(false) },
    )
    return () => { mounted = false }
  }, [])

  const unknown = t('mobile.a5.info.unavailable')
  const value = (text: string | null | undefined) => pending ? t('common.loading') : text || unknown
  const buildKind = isWeb
    ? t(import.meta.env.DEV ? 'mobile.a5.info.webDevelopment' : 'mobile.a5.info.webBuild')
    : t(build?.kind === 'native' ? 'mobile.a5.info.nativeBuild' : 'mobile.a5.info.androidBuild')

  return (
    <article className="min-w-0 space-y-4 text-[var(--ink)]" data-testid="mobile-about-view">
      <section aria-labelledby="mobile-about-name" className="gn-mobile-card space-y-4 p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-[var(--rule-strong)]">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="mobile-about-name" className="text-lg font-semibold">{t('mobile.appName')}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t('mobile.a5.info.aboutIntro')}</p>
          </div>
        </div>
        <dl className="space-y-3 border-t border-[var(--rule)] pt-3">
          <div>
            <dt className="text-xs text-[var(--muted)]">{t('mobile.a5.info.buildChannel')}</dt>
            <dd className="text-sm font-medium" data-testid="mobile-about-build-kind">{buildKind}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">{t(isWeb ? 'mobile.a5.info.webVersion' : 'mobile.a5.info.installedVersion')}</dt>
            <dd className="break-words text-sm font-medium" data-testid="mobile-about-version">{value(build?.versionName)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">{t('mobile.a5.info.versionCode')}</dt>
            <dd className="break-words text-sm font-medium" data-testid="mobile-about-version-code">{isWeb ? t('mobile.a5.info.webNoVersionCode') : value(build?.versionCode)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">{t('mobile.a5.info.rendererFingerprint')}</dt>
            <dd className="select-all break-all font-mono text-xs leading-relaxed" data-testid="mobile-about-fingerprint">
              {value(build?.rendererSha256)}
            </dd>
            <p className="mt-1 text-xs text-[var(--muted)]">{t('mobile.a5.info.fingerprintNote')}</p>
          </div>
        </dl>
      </section>
      <MobileOfflineLicenses t={t} />
    </article>
  )
}
