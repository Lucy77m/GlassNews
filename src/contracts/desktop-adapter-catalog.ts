import { CN_ADAPTER_CATALOG as cn, GLOBAL_ADAPTER_CATALOG } from './adapter-catalog'
import { desktopEnabled } from './desktop-feed-policy'
export * from './adapter-catalog'

export const CN_ADAPTER_CATALOG = cn.map(row => ({ ...row, defaultEnabled: desktopEnabled(row.id, row.defaultEnabled) }))
export const ALL_ADAPTER_CATALOG = [...CN_ADAPTER_CATALOG, ...GLOBAL_ADAPTER_CATALOG]
