import { Flame } from 'lucide-react'
import type { LibraryKind, LibraryMatch } from '@/contracts/library-match'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type { SearchHit, SearchQueryResult } from '@/contracts/r8'
import type { ViewId } from '@/lib/workspace-filters'
import type { SettingsSectionId } from '@/settings/schema'
import type { PaperChoice } from '@/settings/desk-paper'



export type CommandGroupId = 'search' | 'topics' | 'views' | 'themes' | 'actions'

export type ResultSection = 'news' | 'articles' | 'notes' | 'github' | 'other'

export type CommandItem = {
  section?: ResultSection
  platform?: Platform
  sourceLabel?: string
  id: string
  group: CommandGroupId
  label: string
  subtitle?: string
  library?: { kind: LibraryKind; matches: LibraryMatch[]; snippet: string }
  keywords: string
  jump?: { kind: 'topic' | 'source'; topicId?: string; url?: string }
  alternateIds?: readonly string[]
  shortcut?: string
  active?: boolean
  themeSwatch?: { canvas: string; sheet: string; accent: string }
  icon?: typeof Flame
  run: () => void | Promise<void>
}

export type PaletteCommandItemOptions = {
  query: string
  searchResult: SearchQueryResult | null
  clusters: TopicCluster[]
  activeClusterId: string
  view: ViewId
  paperTheme: PaperChoice
  focusMode: boolean
  rightRailCollapsed: boolean
  canOpenContrast: boolean
  networkMode: NetworkMode
  onSelectReading: (tab: 'saved' | 'highlights', id: string, url: string) => void
  onSelectDebate: (id: string) => void
  onSelectCluster: (id: string) => void | Promise<void>
  onSelectSource?: (hit: {
    url: string
    title: string
    platform?: Platform
    sourceLabel?: string
    topicId?: string
  }) => void
  onSelectView: (view: ViewId) => void
  onSelectPaperTheme: (theme: PaperChoice) => void
  onSyncAll?: () => void
  onToggleNetworkMode?: () => void
  onToggleFocusMode: () => void
  onToggleRightRail: () => void
  onOpenContrast: () => void
  onOpenBriefing?: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onOpenSettings: () => void
  onOpenSettingsSection?: (section: SettingsSectionId) => void
  onSelectDossier?: (id: string) => void
  onSelectLocalDoc?: (id: string, url?: string, findTerm?: string) => void
  onOpenHelp: () => void
  onClose: () => void
  setHighlightedId: (id: string | null) => void
  setPreview: (hit: SearchHit) => void
}
