import { ChevronRight, Info, Shield } from 'lucide-react'
import type { ReactNode } from 'react'
import { getMobileRuntimeKind } from '@/mobile/bootstrap-platform'
import type { MobileTranslateFn } from './time-format'

interface Props {
  driverName: string
  t: MobileTranslateFn
  onOpenAbout: () => void
  onOpenPrivacy: () => void
  actions?: ReactNode
}

export function MobileSettingsAppInfoCard({ driverName, t, onOpenAbout, onOpenPrivacy, actions }: Props) {
  return (
    <section className="gn-mobile-card space-y-3 p-4" aria-labelledby="mobile-app-info-heading" data-testid="mobile-settings-app-info">
      <div className="space-y-1">
        <h2 id="mobile-app-info-heading" className="text-sm font-semibold">{t('mobile.settings.aboutSection')}</h2>
        <p className="text-xs text-[var(--muted)]">{t('mobile.settings.aboutDesc')}</p>
      </div>
      <div className="divide-y divide-[var(--rule)] overflow-hidden rounded-lg border border-[var(--rule)]">
        <button type="button" className="gn-mobile-touch flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium" onClick={onOpenAbout} data-testid="mobile-settings-open-about">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{t('mobile.a5.info.aboutTitle')}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        </button>
        <button type="button" className="gn-mobile-touch flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium" onClick={onOpenPrivacy} data-testid="mobile-settings-open-privacy">
          <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{t('mobile.a5.info.privacyTitle')}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        </button>
      </div>
      {actions ? <div className="space-y-3">{actions}</div> : null}
      <p className="break-words text-xs text-[var(--muted)]">
        {t('mobile.settings.runtimeInfo', { runtime: getMobileRuntimeKind(), driver: driverName })}
      </p>
    </section>
  )
}
