import { tr } from '@/i18n/runtime'
import { requestPulseTopicReading } from '@/lib/pulse-view-intent'
import { showToast } from '@/lib/toast-store'
import type { DesktopWorkspace } from './hooks/useDesktopWorkspace'

type OpenTopicScope = Pick<DesktopWorkspace,
  'keywordFiltered' | 'ensureBackendCluster' | 'setDomainFilter' | 'setSelectedClusterId' | 'navigateView'>

/** Opens one exact topic for reading. A topic that is gone or hidden is reported, never swapped for another. */
export async function openRealtimeTopic(scope: OpenTopicScope, topicId: string): Promise<boolean> {
  if (!scope.keywordFiltered.visible.some((cluster) => cluster.id === topicId)) {
    const status = await scope.ensureBackendCluster(topicId)
    if (status === 'missing' || status === 'filtered') {
      showToast(tr(status === 'missing' ? 'common.topicHasBeenCleared' : 'common.topicsHaveBeenFiltered'), 'warning')
      return false
    }
  }
  scope.setDomainFilter('all')
  scope.setSelectedClusterId(topicId)
  requestPulseTopicReading(topicId)
  scope.navigateView('realtime')
  return true
}
