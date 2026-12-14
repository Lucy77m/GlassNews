import { useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReclusterRecentOptions } from '@/contracts/r9'
import { getPlatformAdapter } from '@/platform'

export function ReclusterButton({ sensitivity, onRefresh, onToast }: {
  sensitivity: ReclusterRecentOptions['clusterSensitivity']
  onRefresh?: () => Promise<unknown>
  onToast: (message: string) => void
}) {
  const [pending, setPending] = useState(false)
  const adapter = getPlatformAdapter()
  async function recluster() {
    setPending(true)
    try {
      const result = await adapter.backend.reclusterRecent({ windowHours: 72, clusterSensitivity: sensitivity })
      if (result.ok) {
        await onRefresh?.()
        onToast(`已重算 ${result.scannedSources} 条信源，合并 ${result.mergedTopics} 个热点`)
      } else {
        onToast(result.error ?? '重算未完成，请重试')
      }
    } catch {
      onToast('重算未完成，请重试')
    } finally {
      setPending(false)
    }
  }
  return (
    <EditorialButton variant="secondary" size="sm" disabled={pending || adapter.runtime !== 'electron'}
      onClick={() => void recluster()}>
      {pending ? '正在重算归类…' : '重算近 72 小时热点归类'}
    </EditorialButton>
  )
}
