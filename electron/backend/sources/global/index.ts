import { googletrendsAdapter } from './googletrends'
import { anthropicAdapter } from './anthropic'
import { githubAdapter } from './github'
import { hnAdapter } from './hn'
import { producthuntAdapter } from './producthunt'
import { redditAdapter } from './reddit'
import type { SourceAdapter } from '../types'

export const GLOBAL_ADAPTERS: SourceAdapter[] = [
  googletrendsAdapter,
  hnAdapter,
  githubAdapter,
  producthuntAdapter,
  anthropicAdapter,
]

export { anthropicAdapter, githubAdapter, hnAdapter, producthuntAdapter, redditAdapter }
