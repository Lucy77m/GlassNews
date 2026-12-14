import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { GitHubQuery, GitHubRelease } from '../src/contracts/github'

const root = mkdtempSync(join(tmpdir(), 'glassnews-github-test-'))
vi.mock('electron', () => ({ app: { getPath: () => root }, safeStorage: { isEncryptionAvailable: () => false } }))
const { closeDatabase, getDatabase } = await import('../electron/backend/database')
const { gitHubSearchQuery, handleGitHubRequest, parseGitHubTrending, parseGitHubSearch, parseGitHubReleases } =
  await import('../electron/backend/github-explorer')
const { parseGitHubMarkdown } = await import('../electron/backend/github-readme')
const { getGitHubTrack, recordGitHubRefresh, saveGitHubTrack } = await import('../electron/backend/github-storage')
const query: GitHubQuery = { board: 'all', days: 30, period: 'daily', language: '', topic: '', keyword: '', minStars: 0, hideGuides: false }
const repo = { name: 'owner/project', description: 'A public repository', stars: 120 }

afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

describe('R6 GitHub v8 local storage', () => {
  it('keeps existing v7 RSS, saved workspace and article rows on upgrade and reopened cache', () => {
    const path = join(root, 'glassnews.db')
    // Start from the production schema, then remove the v8-only tables to get a v7 database.
    getDatabase()
    closeDatabase()
    const old = new DatabaseSync(path)
    old.exec(`
      DROP TABLE github_repo_snapshots; DROP TABLE github_tracked_repos; DROP TABLE github_list_cache;
      DROP TABLE github_readme_cache; DROP TABLE github_releases_cache;
      UPDATE schema_meta SET value = '7' WHERE key = 'version';
      INSERT INTO feeds(id,url,title) VALUES ('owned','https://example.test/rss','已有订阅');
      INSERT INTO workspace_state VALUES (1,'{"savedArticles":[{"id":"old"}]}','2026-12-14');
      INSERT INTO article_cache (url_hash,url,title,blocks_json,plain_text,status,fetched_at)
        VALUES ('hash','https://example.test/news','原文','[]','旧正文','ok','2026-12-14');
    `)
    old.close()
    const db = getDatabase()
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('13')
    expect(db.prepare("SELECT title FROM feeds WHERE id='owned'").get()?.title).toBe('已有订阅')
    expect(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload).toBe('{"savedArticles":[{"id":"old"}]}')
    expect(db.prepare("SELECT plain_text FROM article_cache WHERE url_hash='hash'").get()?.plain_text).toBe('旧正文')
    closeDatabase()
    expect(getDatabase().prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name LIKE 'github_%'").get()?.count).toBe(5)
  })

  it('retains notes, records real star observations and deduplicates new Releases across refreshes', () => {
    const db = getDatabase()
    const oldRelease: GitHubRelease = { id: '1', title: '1.0', date: '2026-11-01', notes: '', url: 'https://github.com/owner/project/releases/tag/v1' }
    const newRelease = { ...oldRelease, id: '2', title: '2.0', url: 'https://github.com/owner/project/releases/tag/v2' }
    saveGitHubTrack(db, repo, ['阅读'], '备注')
    recordGitHubRefresh(db, repo.name, undefined, [oldRelease])
    expect(getGitHubTrack(db, repo.name)?.unread).toEqual([])
    recordGitHubRefresh(db, repo.name, { ...repo, stars: 140 }, [newRelease, oldRelease])
    recordGitHubRefresh(db, repo.name, undefined, [newRelease, oldRelease])
    saveGitHubTrack(db, repo, ['工具'])
    closeDatabase()
    expect(getGitHubTrack(getDatabase(), repo.name)).toMatchObject({
      repo: { stars: 140 }, note: '备注', tags: ['工具'], unread: [newRelease],
    })
    expect(getGitHubTrack(getDatabase(), repo.name)?.stars.at(-1)?.count).toBe(140)
  })
})

describe('R6 public GitHub parsing and degraded search', () => {
  it('uses the selected time window with language, topic and star criteria', () => {
    const now = Date.parse('2026-12-14T12:00:00Z')
    expect(gitHubSearchQuery({ ...query, board: 'new', days: 7, language: 'TypeScript', topic: 'mcp' }, now))
      .toContain('created:>=2026-12-07 language:"TypeScript" topic:mcp')
    expect(gitHubSearchQuery({ ...query, board: 'active' }, now)).toContain('stars:>=1000 pushed:>=2026-11-14')
    expect(gitHubSearchQuery({ ...query, board: 'search', keyword: 'editor', minStars: 300 }, now)).toContain('"editor"')
  })

  it('reads existing projects and weekly star gain directly from the trending row', () => {
    expect(parseGitHubTrending('<main><article class="Box-row"><h2><a href="/owner/project">owner / project</a></h2>' +
      '<p>Utility</p><a href="/owner/project/stargazers">1,234</a><a href="/owner/project/forks">56</a>' +
      '<span itemprop="programmingLanguage">Go</span><span>324 stars this week</span></article></main>'))
      .toEqual([{ name: repo.name, stars: 1234, forks: 56, description: 'Utility', language: 'Go', gain: 324 }])
  })

  it('handles raw README images and code as structured blocks and restricts release links to the repo', () => {
    const base = 'https://raw.githubusercontent.com/owner/project/main/README.md'
    const blocks = parseGitHubMarkdown('# 标题\n\n[![logo](docs/logo.png)](https://github.com/owner/project/issues)\n\n![unsafe](file:///temp/a.png)\n\n~~~sh\nnode index.js\n~~~', base)
    expect(blocks).toEqual([
      { type: 'heading', level: 2, text: '标题' },
      { type: 'image', alt: 'logo', originalUrl: 'https://raw.githubusercontent.com/owner/project/main/docs/logo.png',
        proxyUrl: 'https://raw.githubusercontent.com/owner/project/main/docs/logo.png' },
      { type: 'code', text: 'node index.js' },
    ])
    expect(parseGitHubReleases('<feed><entry><id>x</id><title>v1</title><link href="https://github.com/owner/project/releases/tag/v1"/>' +
      '<content type="html">&lt;p&gt;Release notes&lt;/p&gt;</content></entry><entry><title>external</title>' +
      '<link href="https://another.example/releases/tag/v1"/></entry></feed>', repo.name))
      .toMatchObject([{ title: 'v1', notes: 'Release notes' }])
  })

  it('does not surface a private result even with a successful Search API response', () => {
    expect(parseGitHubSearch({ items: [{ full_name: repo.name, stargazers_count: 4, private: true }] })).toEqual([])
  })

  it('degrades a 403 to public website JSON, caches it and retains it when both endpoints fail', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('rate limited', { status: 403 }))
      .mockResolvedValueOnce(Response.json({ payload: { blackbirdSearchRoute: { results: [
        { public: true, followers: 120, hl_trunc_description: 'A <em>public</em> repo',
          repo: { repository: { owner_login: 'owner', name: 'project' } } },
      ] } } }))
      .mockResolvedValueOnce(new Response('unavailable', { status: 429 }))
    vi.stubGlobal('fetch', fetcher)
    try {
      await expect(handleGitHubRequest({ op: 'list', query })).resolves.toMatchObject({
        state: 'fallback', data: [{ name: repo.name, stars: 120, description: 'A public repo' }],
      })
      expect(fetcher.mock.calls[1][1]?.headers).not.toHaveProperty('Authorization')
      await expect(handleGitHubRequest({ op: 'list', query, cacheOnly: true })).resolves.toMatchObject({ state: 'cache' })
      expect(fetcher).toHaveBeenCalledTimes(2)
      await expect(handleGitHubRequest({ op: 'list', query, force: true })).resolves.toMatchObject({
        state: 'stale', data: [{ name: repo.name, stars: 120 }],
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
