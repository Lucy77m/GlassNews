/**
 * Pure TS bridge re-exporting shared source adapters, packs, curated directory,
 * RSS parser, clustering, domain guard, time provenance, and podcast validation.
 * Zero Electron / Node / linkedom dependencies.
 */

export {
  getAdapterById,
  listRegisteredAdapters,
} from '../../electron/backend/sources/registry'
export type {
  AdapterContext,
  RawFeedItem,
  SourceAdapter,
  SourceCategory,
} from '../../electron/backend/sources/types'
export * from '../../electron/backend/feed-parser'
// Unified pure-TS clustering core; the desktop lexicon is injected only in electron/backend.
export * from './clustering'
export * from '../../electron/backend/domain-guard'
export * from '../../electron/backend/time-provenance'
export { validatePodcastAudio } from '../../electron/backend/podcast-audio'
export * from '../contracts/source-packs'
export * from '../contracts/source-directory'
export * from '../contracts/rss-catalog'
