import { SOURCE_DIRECTORY as entries } from './source-directory'
import { desktopFeeds } from './desktop-feed-policy'
export * from './source-directory'

export const SOURCE_DIRECTORY = desktopFeeds(entries)
const byUrl = new Map(SOURCE_DIRECTORY.map(entry => [entry.url, entry]))
export const getDirectoryEntryById = (id: string) => SOURCE_DIRECTORY.find(entry => entry.id === id)
export const getDirectoryEntryByUrl = (url?: string | null) => byUrl.get(url?.trim() ?? '')
export const getSourceCapabilitiesByUrl = (url?: string | null) => getDirectoryEntryByUrl(url)?.capabilities ?? []
