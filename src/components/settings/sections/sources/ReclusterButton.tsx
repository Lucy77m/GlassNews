import { useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReclusterRecentOptions } from '@/contracts/r9'
import { getPlatformAdapter } from '@/platform'
import { useI18n } from '@/i18n/useI18n'

export function ReclusterButton({ sensitivity, onRefresh, onToast }: {
  sensitivity: ReclusterRecentOptions['clusterSensitivity']
  onRefresh?: () => Promise<unknown>
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const [pending, setPending] = useState(false)
  const adapter = getPlatformAdapter()
  async function recluster() {
    setPending(true)
    try {
      const result = await adapter.backend.reclusterRecent({ windowHours: 72, clusterSensitivity: sensitivity })
      if (result.ok) {
        await onRefresh?.()
        onToast(t('settings.sourcesHaveBeenRecalculatedAnd', { scannedSources: result.scannedSources, mergedTopics: result.mergedTopics }), 'success')
      } else {
        onToast(result.error ?? t('settings.recalculationIsNotCompletedPlease'), 'error')
      }
    } catch {
      onToast(t('settings.recalculationIsNotCompletedPlease'), 'error')
    } finally {
      setPending(false)
    }
  }
  return (
    <EditorialButton variant="secondary" size="sm" disabled={pending || adapter.runtime !== 'electron'}
      onClick={() => void recluster()}>
      {pending ? t('settings.recalculatingAndClassifying') : t('settings.recalculateTheHotspotClassificationIn')}
    </EditorialButton>
  )
}
