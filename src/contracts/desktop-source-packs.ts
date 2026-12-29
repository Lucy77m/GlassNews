import { SOURCE_PACKS as packs, listPackSourceIds } from './source-packs'
import { desktopFeeds } from './desktop-feed-policy'
export * from './source-packs'

export const SOURCE_PACKS = packs.map(pack => ({ ...pack, feeds: desktopFeeds(pack.feeds) }))
export const getSourcePack = (id: string) => SOURCE_PACKS.find(pack => pack.id === id)
export const allPackSourceIds = () => SOURCE_PACKS.flatMap(listPackSourceIds)
