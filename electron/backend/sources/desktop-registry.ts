import type { NetworkMode, Platform } from '../../../src/contracts/glassnews'
import { desktopEnabled } from '../../../src/contracts/desktop-feed-policy'
import { listRegisteredAdapters as sharedAdapters } from './registry'

import type { SourceAdapter } from './types'

const ALL_ADAPTERS: SourceAdapter[] = sharedAdapters().map(adapter => ({
  ...adapter, defaultEnabled: desktopEnabled(adapter.id, adapter.defaultEnabled),
  fetchItems: ctx => adapter.fetchItems({ ...ctx, desktop: true }),
}))
const ADAPTER_MAP = new Map<Platform, SourceAdapter>(
  ALL_ADAPTERS.map((adapter) => [adapter.id, adapter]),
)

export function listRegisteredAdapters(networkMode?: NetworkMode): SourceAdapter[] {
  if (!networkMode || networkMode === 'global') {
    return [...ALL_ADAPTERS]
  }
  return ALL_ADAPTERS.filter((adapter) => adapter.networkTier === 'cn-direct')
}

export function getAdapterById(id: Platform): SourceAdapter | undefined {
  return ADAPTER_MAP.get(id)
}
