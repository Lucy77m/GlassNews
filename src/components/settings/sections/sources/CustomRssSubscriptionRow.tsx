import { Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus } from '@/contracts/backend'
import { useI18n } from '@/i18n/useI18n'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { SourceHealthDetails } from './SourceHealthCheckupPanel'

export function CustomRssSubscriptionRow({
  url, status, enabled, onProbe, probing, confirming, onConfirmRemove, onCancelRemove, onRemove,
}: {
  url: string
  status?: BackendSyncStatus
  enabled: boolean
  onProbe?: (url: string) => void
  probing: boolean
  confirming: boolean
  onConfirmRemove: () => void
  onCancelRemove: () => void
  onRemove: () => void
}) {
  const { t, locale } = useI18n()
  return (
    <div className="gn-caption flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <span className="block truncate font-mono text-[var(--ink)]">{url}</span>
        <SourceHealthDetails status={status} />
        <span className="gn-meta mt-0.5 block text-[var(--ink-subtle)]">
          {status?.lastSyncedAt
            ? t('settings.lastSync', { v0: new Date(status.lastSyncedAt).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })
            : t('settings.notSyncedSuccessfullyYet')}
          {status?.lastError ? (
            <span className="ml-2 text-[var(--vermilion)]">{t('settings.fail')}{' '}{status.lastError}
            </span>
          ) : null}
        </span>
      </div>
      {onProbe && (
        <EditorialButton variant="ghost" size="sm" disabled={probing}
          aria-label={t('settings.speedTest') + url} onClick={() => onProbe(url)}>{t('settings.speedTest2')}</EditorialButton>
      )}
      <EditorialToggle ariaLabel={t('settings.enableSubscription') + url} checked={enabled}
        onChange={(enabled) => updateSettings((current) => ({
          ...current,
          sources: {
            ...current.sources,
            disabledCustomRssUrls: enabled
              ? current.sources.disabledCustomRssUrls.filter((item) => item !== url)
              : [...new Set([...current.sources.disabledCustomRssUrls, url])],
          },
        }))} />
      {confirming ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <EditorialButton
            variant="danger"
            size="sm"
            onClick={onRemove}
          >{t('settings.confirmRemoval2')}</EditorialButton>
          <EditorialButton
            variant="ghost"
            size="sm"
            onClick={onCancelRemove}
          >{t('common.cancel')}</EditorialButton>
        </div>
      ) : (
        <EditorialButton
          variant="ghost"
          size="sm"
          aria-label={t('settings.removeSubscription', { url })}
          icon={<Trash2 size={14} />}
          onClick={onConfirmRemove}
          className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
        >{t('settings.remove2')}</EditorialButton>
      )}
    </div>
  )
}
