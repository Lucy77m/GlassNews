import { useState } from 'react'
import { GLASSNEWS_RELEASES_WEB_URL } from '@/contracts/release-repository'
import type { MobileReleaseCheckResult } from '@/mobile/engine/update-check-service'
import { openOriginalUrl } from '@/mobile/native/device-bridge'
import { MobileModalDialog } from './MobileModalDialog'
import type { MobileTranslateFn } from './time-format'

type Status = MobileReleaseCheckResult | { kind: 'checking' }

function statusText(status: Status, t: MobileTranslateFn): string {
  switch (status.kind) {
    case 'available':
      return t('mobile.a5.update.available', { latest: status.latestVersion, current: status.currentVersion })
    case 'same_version':
      return t('mobile.a5.update.sameVersion', { latest: status.latestVersion })
    case 'older_release':
      return t('mobile.a5.update.olderRelease', { latest: status.latestVersion, current: status.currentVersion })
    case 'not_published': return t('mobile.a5.update.noRelease')
    case 'rate_limited': return t('mobile.a5.update.rateLimited')
    case 'unverified': return t('mobile.a5.update.unverified')
    case 'preview_unavailable': return t('mobile.a5.update.preview')
    case 'unreachable': return t('mobile.a5.update.unreachable')
    case 'unknown_version': return t('mobile.a5.update.unknownVersion')
    case 'cancelled': return t('mobile.a5.update.cancelled')
    case 'checking': return t('mobile.a5.update.checking')
  }
}

export function MobileUpdateCheckSheet({ status, t, onDismiss }: { status: Status; t: MobileTranslateFn; onDismiss: () => void }) {
  const [openFailed, setOpenFailed] = useState(false)
  const title = t('mobile.a5.update.check')
  const openReleasePage = async () => {
    try {
      setOpenFailed(!await openOriginalUrl(GLASSNEWS_RELEASES_WEB_URL))
    } catch {
      setOpenFailed(true)
    }
  }
  return (
    <MobileModalDialog
      onDismiss={onDismiss}
      className="gn-mobile-dialog fixed inset-0 flex h-full w-full items-end justify-center bg-[var(--scrim)] p-3 sm:items-center"
      aria-label={title}
      data-testid="mobile-manual-updates"
    >
      <div className="gn-mobile-card w-full max-w-sm space-y-3 bg-[var(--sheet)] p-4">
        <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
        <p role="status" className="text-sm leading-relaxed text-[var(--muted)]">{statusText(status, t)}</p>
        {openFailed && <p role="alert" className="text-xs text-[var(--ink)]">{t('mobile.a5.update.openFailed')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {status.kind !== 'checking' && (
            <button type="button" className="gn-mobile-touch rounded-lg border border-[var(--rule)] px-3 text-sm text-[var(--ink)]"
              onClick={() => void openReleasePage()}>
              {t('mobile.a5.update.openPage')}
            </button>
          )}
          <button type="button" className="gn-mobile-touch rounded-lg border border-[var(--rule)] px-3 text-sm text-[var(--ink)]" onClick={onDismiss}>
            {t('mobile.a3.common.close')}
          </button>
        </div>
      </div>
    </MobileModalDialog>
  )
}
