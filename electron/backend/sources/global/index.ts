import { googletrendsAdapter } from './googletrends'
import { anthropicAdapter } from './anthropic'
import { githubAdapter } from './github'
import { hnAdapter } from './hn'
import { producthuntAdapter } from './producthunt'
import { redditAdapter } from './reddit'
import { hfPapersAdapter } from './hf-papers'
import { polymarketAdapter } from './polymarket'
import type { SourceAdapter } from '../types'

export const GLOBAL_ADAPTERS: SourceAdapter[] = [
  googletrendsAdapter,
  hnAdapter,
  githubAdapter,
  producthuntAdapter,
  anthropicAdapter,
  hfPapersAdapter,
  polymarketAdapter,
]

export { anthropicAdapter, githubAdapter, hfPapersAdapter, hnAdapter, polymarketAdapter, producthuntAdapter, redditAdapter }
