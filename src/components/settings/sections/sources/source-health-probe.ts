import type { BackendSyncAllOptions } from '@/contracts/backend'
import type { Platform } from '@/contracts/glassnews'
import type { SourceHealthProbeItem, SourceHealthProbeRequest } from '@/contracts/r9'
import type { DesktopSettingsV1 } from '@/settings/schema'

type Sources = DesktopSettingsV1['sources']

export type ProbeAction = Pick<SourceHealthProbeRequest, 'scope' | 'targetType' | 'adapterId' | 'feedUrl'>

export function singleProbeRequestFor(item: Pick<SourceHealthProbeItem, 'targetType' | 'id' | 'url'>): ProbeAction | null {
  if (item.targetType === 'adapter') return { scope: 'single', targetType: 'adapter', adapterId: item.id as Platform }
  return item.url ? { scope: 'single', targetType: 'rss', feedUrl: item.url } : null
}

export type ProbeSourceLists = Pick<BackendSyncAllOptions, 'enabledAdapterIds' | 'cnRssFeeds' | 'globalRssFeeds' | 'customRssUrls'>

export function buildProbeRequest(action: ProbeAction, sources: Sources, lists: ProbeSourceLists): SourceHealthProbeRequest {
  const retrievingSingle = action.scope === 'single'
  return {
    ...action,
    ...(action.scope === 'failed-only' || action.scope === 'single' ? { bypassCooldown: true } : {}),
    networkMode: sources.networkMode,
    enabledAdapterIds: lists.enabledAdapterIds ?? [],
    enabledSourcePacks: sources.enabledSourcePacks,
    disabledPackSources: sources.disabledPackSources,
    cnRssFeeds: retrievingSingle ? sources.cnRssPresets : lists.cnRssFeeds ?? [],
    globalRssFeeds: retrievingSingle ? sources.globalRssPresets : lists.globalRssFeeds ?? [],
    customRssUrls: retrievingSingle ? sources.customRssUrls : lists.customRssUrls ?? [],
  }
}
