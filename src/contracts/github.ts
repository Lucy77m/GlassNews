import type { ArticleBlock } from './backend'

export const GITHUB_LANGUAGES = ['TypeScript', 'JavaScript', 'Python', 'Rust', 'Go', 'Java', 'C++', 'C#', 'Swift'] as const
export const GITHUB_FIELDS = [
  ['llm', 'github.field.llm'],
  ['mcp', 'github.field.mcp'],
  ['developer-tools', 'github.field.developerTools'],
  ['self-hosted', 'github.field.selfHosted'],
  ['frontend', 'github.field.frontend'],
  ['productivity', 'github.field.productivity'],
] as const

export type GitHubBoard = 'trending' | 'new' | 'all' | 'active' | 'search' | 'tracked'
export type GitHubQuery = {
  board: Exclude<GitHubBoard, 'tracked'>
  period: 'daily' | 'weekly' | 'monthly'
  days: 1 | 7 | 30 | 180 | 365
  language: string
  topic: string
  keyword: string
  minStars: number
  hideGuides: boolean
}

export interface GitHubRepo {
  name: string
  description: string
  language?: string
  stars: number
  forks?: number
  gain?: number
  license?: string
  updatedAt?: string
  branch?: string
  topics?: string[]
}

export interface GitHubRelease {
  id: string
  title: string
  url: string
  date: string
  notes: string
}

export interface GitHubBrief {
  overview: string
  uses: string[]
  caveats: string[]
}

export interface GitHubReadme {
  blocks: ArticleBlock[]
  source: string
  brief?: GitHubBrief
}

export interface GitHubTrack {
  repo: GitHubRepo
  tags: string[]
  note: string
  stars: { date: string; count: number }[]
  unread: GitHubRelease[]
  /** Part of the stored record could not be read. What is shown is the readable rest. */
  damaged?: boolean
}

export type GitHubProblem =
  | 'api-auth' | 'api-forbidden' | 'api-rate-limit'
  | 'http-forbidden' | 'http-rate-limit'
  | 'offline' | 'unreachable' | 'request-failed' | 'readme-unavailable'

export type GitHubNotice =
  | 'partial-search' | 'web-fallback' | 'web-fallback-failed'
  | 'track-stars-stale' | 'track-releases-stale' | 'track-all-stale'

export type GitHubResult<T> = {
  data: T | null
  fetchedAt?: string
  state: 'cache' | 'live' | 'fallback' | 'stale' | 'error'
  problem?: GitHubProblem
  notice?: GitHubNotice
  /** Legacy display text; native views render the bounded codes above. */
  message?: string
}

export type GitHubRequest =
  | { op: 'list'; query: GitHubQuery; cacheOnly?: boolean; force?: boolean }
  | { op: 'readme' | 'releases' | 'metadata'; repo: GitHubRepo; cacheOnly?: boolean; force?: boolean }
  | { op: 'tracks' }
  | { op: 'save-track'; repo: GitHubRepo; tags?: string[]; note?: string }
  | { op: 'remove-track' | 'acknowledge' | 'refresh-track' | 'brief'; name: string }

export type GitHubResponse =
  | GitHubResult<GitHubRepo[]>
  | GitHubResult<GitHubReadme>
  | GitHubResult<GitHubRepo>
  | GitHubResult<GitHubRelease[]>
  | GitHubTrack[]
  | GitHubTrack
  | GitHubResult<GitHubTrack>
  | GitHubBrief
  | null

export const githubRepoUrl = (name: string) => 'https://github.com/' + name.split('/').map(encodeURIComponent).join('/')
