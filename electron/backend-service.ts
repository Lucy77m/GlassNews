import type { ArticleDocument, BackendReadArticleInput } from '../src/contracts/backend'
import { readAndCacheArticle } from './backend/article-reader'
import { closeDatabase } from './backend/database'
import { type FetchLike } from './backend/net-client'

export { parseFeedXml } from './backend/feed-parser'
export { probeBackendSources } from './backend/source-health'
export { reclusterRecentTopics } from './backend/recluster'
export {
  initializeBackend,
  readBackendWorkspace,
  writeBackendWorkspace,
  listBackendClusters,
  getBackendTopicDetail,
  captureBackendSource,
} from './backend/topic-store'
export {
  listBackendSnapshots,
  listBackendChanges,
} from './backend/snapshots'
export {
  listBackendFeeds,
  listBackendSyncStatus,
  refreshBackendTopic,
  syncBackendFeed,
  syncBackendFeeds,
  listBackendAdapterStatuses,
  syncBackendAdapter,
  syncBackendAll,
} from './backend/sync-engine'
export {
  listBackendChannelItems,
  listBackendChannelPreviews,
  searchBackendLocal,
} from './backend/channel-queries'
export {
  listBackendDebateRuns,
  getBackendDebateRun,
  runBackendDebate,
  proxyBackendImage,
} from './backend/debate-runner'
export { runSwarm } from './backend/swarm-runner'
export { askSwarmInterview, listInterviews as listSwarmInterviewRecords } from './backend/swarm-interview'
export {
  listSwarmRuns,
  getSwarmRun,
  deleteSwarmRun,
  listSwarmInterviews,
  clearSwarmInterviews,
} from './backend/swarm-store'

export async function readBackendArticle(
  input: BackendReadArticleInput,
  options: { fetchImpl?: FetchLike; retries?: number; timeoutMs?: number } = {},
): Promise<ArticleDocument> {
  return readAndCacheArticle(input, options)
}

export function closeBackend(): void {
  closeDatabase()
}
