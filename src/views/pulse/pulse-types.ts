import type { ToastFn } from '@/lib/toast-store'
import type { BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { type ActiveCategoryKey, type CustomCategoryKey } from '@/lib/workspace-filters'
import type { ContextAction } from '@/components/common/ContextActions'
import { type PlatformCredentialSummary } from '@/platform'
import type { ReadStateController } from '@/lib/use-read-state'
import type { CustomTopicRule, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { type PulseSortMode } from './LiveWireRail'
import type { TopicVisibility } from '@/lib/topic-visibility'
import type { RuleSettingsTarget } from './TopicVisibilityDialog'
import { type LensMode } from './OpticalPerspectiveLens'

export type PulseViewProps = {
  revision?: number
  clusters: TopicCluster[]
  /** R29：当前关键字过滤后的全部分类簇（用于泛 AI 讨论计数与实体热词建议）。 */
  allClusters?: TopicCluster[]
  domainFilter: ActiveCategoryKey
  customTopic?: CustomTopicRule
  customTopicMatches: Map<CustomCategoryKey, TopicCluster[]>
  onEditTopic: (scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => void
  getTopicActions: (id: string) => ContextAction[]
  defaultLens?: LensMode
  defaultSortMode?: PulseSortMode
  rightRailCollapsed?: boolean
  onExpandRightRail?: () => void
  webViewSuppressed?: boolean
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  savedUrls: Set<string>
  syncing?: boolean
  syncProgress?: BackendSyncProgress | null
  adapterStatuses?: SourceAdapterStatus[]
  /** 列表过滤前后的数据，供「为什么看到 / 为什么没看到」使用。 */
  topicVisibility?: TopicVisibility
  onOpenRuleSettings?: (target: RuleSettingsTarget) => void
  onSelectCategory?: (category: import('@/contracts/glassnews').TopicCategory) => void
  onResetDomain: () => void
  selectedClusterId: string
  onSelectCluster: (id: string) => void
  onSetTrackingStatus: (
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => void
  onTogglePin: (clusterId: string) => void
  onSaveSnapshot: (clusterId: string) => void
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onSyncAll: () => void
  onOpenChangeLog: (clusterId: string) => void
  onContrast: (clusterId: string) => void
  onDebate: (clusterId: string) => void
  onOpenChannels: (platform: Platform, sourceUrl?: string, sourceLabel?: string) => void
  onOpenSourcesSettings: () => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onCapture: () => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
  onEnsureTopic?: (topicId: string) => Promise<string>
  onOpenBriefing?: () => void
  unreadAlertCount?: number
  readState?: ReadStateController
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
}
