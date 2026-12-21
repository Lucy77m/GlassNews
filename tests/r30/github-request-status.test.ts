import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitHubQuery } from '@/contracts/github'
import { migrateGitHub } from '../../electron/backend/github-storage'

const db = new DatabaseSync(':memory:')
db.exec('CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
migrateGitHub(db)
vi.mock('electron', () => ({}))
vi.mock('../../electron/backend/database', () => ({ getDatabase: () => db }))
vi.mock('../../electron/settings-service', () => ({ readDecryptedCredential: () => undefined }))
vi.mock('../../electron/backend/github-brief', () => ({ generateGitHubBrief: vi.fn() }))
const { handleGitHubRequest } = await import('../../electron/backend/github-explorer')
const { parseGitHubMarkdown, parseGitHubReadmeHtml } = await import('../../electron/backend/github-readme')

const base: GitHubQuery = { board: 'search', days: 30, period: 'daily', language: '', topic: '', keyword: '', minStars: 0, hideGuides: false }
const fetcher = vi.fn<typeof fetch>()
let run = 0
beforeEach(() => {
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 21, 12, 2 * run++)))
  vi.stubGlobal('fetch', fetcher.mockReset().mockRejectedValue(new Error('No external I/O: fixture not configured')))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
afterAll(() => db.close())

describe('R30 GitHub status boundary through the existing request handler', () => {
  it('keeps useful unauthenticated public search results and distinguishes denied API (403) from confirmed limit', async () => {
    const query = { ...base, keyword: 'permission-record' }
    const publicResult = Response.json({ payload: { results: [
      { public: true, followers: 1200, repo: { repository: { owner_login: 'edition', name: 'fixture' } } },
    ] } })
    fetcher.mockResolvedValueOnce(new Response('Permission denied, synthetic upstream body', { status: 403 }))
      .mockResolvedValueOnce(publicResult).mockResolvedValueOnce(new Response('', { status: 503 }))
    const result = await handleGitHubRequest({ op: 'list', query })
    const expectedRepo = { name: 'edition/fixture', stars: 1200 }
    expect(result).toMatchObject({ state: 'fallback', problem: 'api-forbidden', notice: 'web-fallback', data: [expectedRepo] })
    expect(JSON.stringify(result)).not.toContain('synthetic upstream body')
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).hostname)).toEqual(['api.github.com', 'github.com'])
    for (const [, options] of fetcher.mock.calls) expect(new Headers(options?.headers).has('authorization')).toBe(false)
    await expect(handleGitHubRequest({ op: 'list', query, cacheOnly: true })).resolves.toMatchObject({
      state: 'cache', notice: 'web-fallback', data: [expectedRepo],
    })
    await expect(handleGitHubRequest({ op: 'list', query, force: true })).resolves.toMatchObject({
      state: 'stale', problem: 'api-forbidden', notice: 'web-fallback-failed', data: [expectedRepo],
    })
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('keeps the actual API 429 code even if its public fallback also fails', async () => {
    const query = { ...base, keyword: 'throttled-record' }
    fetcher.mockResolvedValueOnce(new Response('Not passed to the UI', { status: 429 }))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
    const result = await handleGitHubRequest({ op: 'list', query })
    expect(result).toMatchObject({ state: 'error', problem: 'api-rate-limit', notice: 'web-fallback-failed', data: null })
    expect(JSON.stringify(result)).not.toContain('Not passed to the UI')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('distinguishes a real disconnect from a failed reachability check, without claiming the repo has no Releases', async () => {
    const repo = { name: 'edition/offline-fixture', stars: 1, description: '' }
    fetcher.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'))
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ENETUNREACH' } }))
      .mockResolvedValueOnce(new Response('', { status: 429 }))
    await expect(handleGitHubRequest({ op: 'releases', repo })).resolves.toMatchObject({
      state: 'error', problem: 'offline', data: null,
    })
    await expect(handleGitHubRequest({ op: 'readme', repo })).resolves.toMatchObject({
      state: 'error', problem: 'unreachable', data: null,
    })
    await expect(handleGitHubRequest({ op: 'releases', repo })).resolves.toMatchObject({
      state: 'error', problem: 'http-rate-limit', data: null,
    })
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('retains renderable file-level originals for Markdown and HTML README images', () => {
    const rawReadme = 'https://raw.githubusercontent.com/edition/blob/main/README.md'
    const expected = [
      { type: 'image', alt: 'Poster', proxyUrl: 'https://raw.githubusercontent.com/edition/blob/main/docs/poster.png',
        originalUrl: 'https://raw.githubusercontent.com/edition/blob/main/docs/poster.png' },
    ]
    expect(parseGitHubMarkdown('![Poster](docs/poster.png)', rawReadme)).toEqual(expected)
    expect(parseGitHubReadmeHtml(
      '<article class="markdown-body"><img src="https://github.com/edition/blob/blob/main/docs/poster.png" alt="Poster"><img src=""></article>',
      rawReadme,
    )).toEqual(expected)
  })
})
