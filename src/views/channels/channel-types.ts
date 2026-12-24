import type { ToastFn } from '@/lib/toast-store'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ReadStateController } from '@/lib/use-read-state'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { type ChannelDirectoryModel, type ChannelEntry, type NewsstandFilter } from '@/lib/channel-directory'

export type ChannelMode = 'overview' | 'reader'

export type ChannelsViewProps = {
  mode: ChannelMode
  onModeChange: (mode: ChannelMode) => void
  directory: ChannelDirectoryModel
  newsstandFilter: NewsstandFilter
  onNewsstandFilterChange: (filter: NewsstandFilter) => void
  pinnedChannelKeys: string[]
  adapterStatuses: SourceAdapterStatus[]
  settings: SettingsV1
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  activeChannel?: ChannelEntry
  initialSourceUrl?: string
  savedUrls: Set<string>
  syncingAdapterId: Platform | null
  syncingChannelKey?: string | null
  backendSyncing?: boolean
  onSyncAdapter: (adapterId: Platform) => Promise<void> | void
  onSyncFeedUrls?: (feedUrls: string[], label?: string) => Promise<{ ok: boolean; imported?: number; failed?: number }> | void
  onRefreshChannel: (entry: ChannelEntry) => Promise<void> | void
  onTogglePinChannel: (entry: ChannelEntry) => void
  onSelectChannel: (entry: ChannelEntry, sourceUrl?: string) => void
  onToggleSaveArticle: (source: SourceItem) => void
  onOpenAiDeskForSource: (source: SourceItem) => void
  onOpenSourcesSettings: () => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
  readState?: ReadStateController
}
