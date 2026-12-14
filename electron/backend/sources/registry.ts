import type { NetworkMode, Platform } from '../../../src/contracts/glassnews'
import { CN_DIRECT_ADAPTERS } from './cn'
import { GLOBAL_ADAPTERS } from './global'
import type { SourceAdapter } from './types'

const ALL_ADAPTERS: SourceAdapter[] = [...CN_DIRECT_ADAPTERS, ...GLOBAL_ADAPTERS]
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
