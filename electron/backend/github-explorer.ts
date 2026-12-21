import { parseHTML } from 'linkedom'
import {
  GITHUB_FIELDS, GITHUB_LANGUAGES, githubRepoUrl,
  type GitHubNotice, type GitHubProblem, type GitHubQuery, type GitHubReadme, type GitHubRelease,
  type GitHubRepo, type GitHubRequest, type GitHubResponse, type GitHubResult,
} from '../../src/contracts/github'
import { getDatabase } from './database'
import { parseFeedXml } from './feed-parser'
import { fetchGitHubReadme } from './github-readme'
import { generateGitHubBrief } from './github-brief'
import {
  getGitHubTrack, listGitHubTracks, readGitHubCache, recordGitHubRefresh,
  saveGitHubTrack, writeGitHubCache, type GitHubCache,
} from './github-storage'
import { fetchJson, fetchText, NetHttpError } from './net-client'
import { readDecryptedCredential } from '../settings-service'
import { GitHubRequestFailure, githubRequestProblem } from './github-request-status'

const HOUR = 3600000
const DAY = HOUR * 24
const FETCH = { retries: 0, timeoutMs: 10000, maxBytes: 4000000 }
const repoPattern = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i
const isRepo = (value: string) => repoPattern.test(value) && !value.endsWith('/.') && !value.endsWith('/..')
const clean = (value: unknown, limit = 500) => typeof value === 'string' ? value.trim().slice(0, limit) : ''
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
const list = (value: unknown) => Array.isArray(value) ? value : []
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
const text = (value: string | null | undefined) => value?.replace(/\s+/g, ' ').trim() ?? ''
const numberFromText = (value: string | null | undefined) => {
  const digits = text(value).replace(/,/g, '')
  return /^\d+$/.test(digits) ? count(Number(digits)) : undefined
}
const topicTerms: Record<string, RegExp> = {
  llm: /\b(ai|llms?|machine learning|inference|transformers?)\b/i,
  mcp: /\b(mcp|agents?|agentic|model context protocol)\b/i,
  'developer-tools': /\b(cli|debugger|compiler|developer|sdk|testing|devtools)\b/i,
  'self-hosted': /\b(self.host(ed|ing)|home.server|docker|homelab)\b/i,
  frontend: /\b(frontend|react|vue|svelte|css|ui|web components?)\b/i,
  productivity: /\b(productivity|notes|workflow|task manager|automation|launcher)\b/i,
}
const guideNames = /^(?:awesome(?:-|$)|freecodecamp$|build-your-own-x$|public-apis$|developer-roadmap$|computer-science$|the-book-of-secret-knowledge$)|(?:-roadmap|-tutorials?)$/i

export function gitHubSearchQuery(query: GitHubQuery, now = Date.now()) {
  const date = (days: number) => new Date(now - days * DAY).toISOString().slice(0, 10)
  const terms = ['is:public', 'fork:false']
  if (query.board === 'active') terms.push('archived:false')
  const minimum = Math.max(query.minStars, query.board === 'active' ? 1000 : 0)
  if (minimum > 0) terms.push('stars:>=' + minimum)
  else if (query.board === 'all') terms.push('stars:>=10000')
  else if (query.board === 'search' && !query.keyword && !query.language && !query.topic) terms.push('stars:>0')
  if (query.board === 'new') terms.push('created:>=' + date(query.days))
  if (query.board === 'active') terms.push('pushed:>=' + date(30))
  if (query.language) terms.push('language:"' + query.language + '"')
  if (query.topic) terms.push('topic:' + query.topic)
  if (query.keyword) terms.unshift('"' + query.keyword.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim() + '"')
  return terms.join(' ')
}

function normalizeQuery(value: unknown): GitHubQuery {
  const q = obj(value)
  return {
    board: q.board === 'search' || q.board === 'new' || q.board === 'all' || q.board === 'active' ? q.board : 'trending',
    period: q.period === 'weekly' || q.period === 'monthly' ? q.period : 'daily',
    days: q.days === 1 || q.days === 7 || q.days === 180 || q.days === 365 ? q.days : 30,
    keyword: q.board === 'search' ? clean(q.keyword, 120) : '',
    language: GITHUB_LANGUAGES.find((language) => language === q.language) ?? '',
    topic: GITHUB_FIELDS.find(([topic]) => topic === q.topic)?.[0] ?? '',
    minStars: Math.min(1000000, count(q.minStars) ?? 0),
    hideGuides: q.board === 'all' && q.hideGuides === true,
  }
}

export function parseGitHubTrending(html: string): GitHubRepo[] {
  const { document } = parseHTML(html)
  const rows = document.querySelectorAll('article.Box-row')
  if (!rows.length && !document.querySelector('main .blankslate')) throw new Error('GitHub 热榜响应缺少榜单')
  return [...rows].flatMap((row) => {
    const name = row.querySelector('h2 a')?.getAttribute('href')?.replace(/^\//, '') ?? ''
    const stars = numberFromText(row.querySelector('a[href$="/stargazers"]')?.textContent)
    if (!isRepo(name) || stars === undefined) return []
    return [{
      name, stars, description: text(row.querySelector('p')?.textContent),
      language: text(row.querySelector('[itemprop="programmingLanguage"]')?.textContent) || undefined,
      forks: numberFromText(row.querySelector('a[href$="/forks"]')?.textContent),
      gain: numberFromText(row.textContent?.match(/([\d,]+)\s+stars\s+(?:today|this week|this month)/i)?.[1]),
    }]
  })
}

export function parseGitHubSearch(payload: unknown, fallback = false): GitHubRepo[] {
  const root = obj(payload)
  const rows = fallback ? obj(obj(root.payload).blackbirdSearchRoute).results ?? obj(root.payload).results : root.items
  if (!Array.isArray(rows)) throw new Error('GitHub 搜索返回了无法读取的结果')
  return rows.flatMap((raw) => {
    const row = obj(raw)
    const repository = obj(obj(row.repo).repository)
    const name = fallback ? clean(repository.owner_login) + '/' + clean(repository.name) : clean(row.full_name)
    const stars = count(fallback ? row.followers : row.stargazers_count)
    if (!isRepo(name) || stars === undefined || row.private === true || row.public === false) return []
    const highlighted = clean(fallback ? row.hl_trunc_description : row.description, 1200)
    return [{
      name, stars, description: highlighted.replace(/<\/?em\b[^>]*>/gi, ''),
      language: clean(row.language) || undefined,
      forks: count(row.forks_count),
      license: clean(obj(row.license).spdx_id) || undefined,
      updatedAt: clean(row.pushed_at ?? row.updated_at ?? repository.updated_at) || undefined,
      branch: clean(row.default_branch, 200) || undefined,
      topics: list(row.topics).map((topic) => clean(topic, 80)).filter(Boolean),
    }]
  })
}

export function parseGitHubReleases(xml: string, name: string): GitHubRelease[] {
  if (!/<feed(?:\s|>)/i.test(xml)) throw new Error('GitHub Releases 返回了无法读取的 Atom')
  const prefix = githubRepoUrl(name).toLowerCase() + '/releases/'
  return parseFeedXml(xml).filter((entry) => entry.url.toLowerCase().startsWith(prefix)).map((entry) => ({
    id: entry.id ?? entry.url, title: entry.title, url: entry.url,
    date: entry.publishedAt ?? '', notes: entry.excerpt,
  }))
}

export function parseGitHubRepoPage(html: string, repo: GitHubRepo): GitHubRepo {
  const { document } = parseHTML(html)
  const scripts = document.querySelectorAll('script[type="application/json"][data-target="react-app.embeddedData"]')
  for (const script of scripts) {
    let payload: Record<string, unknown>
    try {
      payload = obj(obj(JSON.parse(script.textContent ?? '')).payload)
    } catch {
      continue
    }
    const info = obj(payload.sidebarAbout)
    const name = clean(info.ownerLogin) + '/' + clean(info.repoName)
    if (name.toLowerCase() !== repo.name.toLowerCase() || obj(info.repo).isPrivate === true) continue
    const license = obj(obj(info.repo).license)
    const layout = obj(payload.codeViewLayoutRoute)
    return {
      ...repo,
      stars: count(info.stargazerCount) ?? repo.stars,
      forks: count(info.forksCount) ?? repo.forks,
      license: clean(license.spdxId ?? license.spdx_id ?? license.name) || repo.license,
      branch: clean(obj(layout.repo).defaultBranch, 200) || repo.branch,
      updatedAt: clean(obj(layout.repo).updatedAt) || repo.updatedAt,
    }
  }
  throw new Error('GitHub 仓库页面暂未提供可读取的公开资料')
}

async function readPublicRepoPage(repo: GitHubRepo) {
  const html = await fetchText(githubRepoUrl(repo.name), { ...FETCH, headers: { Accept: 'text/html' } })
  return parseGitHubRepoPage(html, repo)
}

type GitHubLoad<T> = Pick<GitHubResult<T>, 'notice' | 'problem'> & { data: T; fallback?: boolean }

const inFlight = new Map<string, Promise<GitHubResult<unknown>>>()
async function cached<T>(
  table: GitHubCache, key: string, ttl: number, options: { cacheOnly?: boolean; force?: boolean },
  load: () => Promise<GitHubLoad<T>>,
): Promise<GitHubResult<T>> {
  const db = getDatabase()
  const row = readGitHubCache(db, table, key)
  const fromCache = (state: GitHubResult<T>['state'], problem?: GitHubProblem, notice?: GitHubNotice): GitHubResult<T> => {
    const data = row ? JSON.parse(row.payload) as T : null
    if (data && row?.ai_brief_json && table === 'github_readme_cache') {
      Object.assign(data, { brief: JSON.parse(row.ai_brief_json) })
    }
    return { data, state,
      fetchedAt: row ? new Date(row.fetched_at).toISOString() : undefined,
      problem, notice: notice ?? (row?.source === 'fallback' ? 'web-fallback' : undefined) }
  }
  if (options.cacheOnly) return fromCache(row && Date.now() - row.fetched_at >= ttl ? 'stale' : 'cache')
  if (!options.force && row && Date.now() - row.fetched_at < (row.source === 'fallback' ? 5 * 60000 : ttl)) {
    return fromCache('cache')
  }
  const flightKey = table + ':' + key
  const running = inFlight.get(flightKey)
  if (running) return running as Promise<GitHubResult<T>>
  const request = (async (): Promise<GitHubResult<T>> => {
    try {
      const next = await load()
      const now = Date.now()
      writeGitHubCache(db, table, key, next.data, next.fallback ? 'fallback' : 'live', now)
      if (table === 'github_readme_cache') {
        const updated = readGitHubCache(db, table, key)
        if (updated?.ai_brief_json) Object.assign(next.data as GitHubReadme, { brief: JSON.parse(updated.ai_brief_json) })
      }
      return { data: next.data, state: next.fallback ? 'fallback' : 'live', problem: next.problem,
        notice: next.notice, fetchedAt: new Date(now).toISOString() }
    } catch (error) {
      return fromCache(row ? 'stale' : 'error', githubRequestProblem(error),
        error instanceof GitHubRequestFailure ? error.notice : undefined)
    } finally {
      inFlight.delete(flightKey)
    }
  })()
  inFlight.set(flightKey, request)
  return request
}

const cooldowns = new Map<boolean, { until: number; problem: GitHubProblem }>()
async function search(terms: string, perPage = 60): Promise<GitHubLoad<GitHubRepo[]>> {
  const token = readDecryptedCredential('github-pat')
  const api = 'https://api.github.com/search/repositories?' + new URLSearchParams({
    q: terms, sort: 'stars', order: 'desc', per_page: String(perPage),
  })
  const authenticated = Boolean(token)
  const cooldown = cooldowns.get(authenticated)
  let apiProblem: GitHubProblem
  if (cooldown && cooldown.until > Date.now()) {
    apiProblem = cooldown.problem
  } else {
    try {
      const payload = await fetchJson(api, {
        ...FETCH, redirect: 'error', headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      })
      return { data: parseGitHubSearch(payload), notice: obj(payload).incomplete_results === true ? 'partial-search' : undefined }
    } catch (error) {
      apiProblem = githubRequestProblem(error, true)
      if (!(error instanceof NetHttpError) || ![401, 403, 429].includes(error.status)) throw error
      cooldowns.set(authenticated, { until: Date.now() + 60000, problem: apiProblem })
    }
  }
  const url = 'https://github.com/search?' + new URLSearchParams({ q: terms, type: 'repositories', s: 'stars', o: 'desc' })
  try {
    const data = parseGitHubSearch(await fetchJson(url, { ...FETCH, headers: { Accept: 'application/json' } }), true)
    return { data, fallback: true, problem: apiProblem, notice: 'web-fallback' }
  } catch (error) {
    const problem = githubRequestProblem(error)
    throw new GitHubRequestFailure(problem === 'offline' ? problem : apiProblem, 'web-fallback-failed')
  }
}

function refreshReleases(repo: GitHubRepo, options: { cacheOnly?: boolean; force?: boolean }) {
  return cached('github_releases_cache', repo.name.toLowerCase(), HOUR, options, async () => {
    const data = parseGitHubReleases(await fetchText(githubRepoUrl(repo.name) + '/releases.atom', FETCH), repo.name)
    recordGitHubRefresh(getDatabase(), repo.name, undefined, data)
    return { data }
  })
}

function requireRepo(value: unknown): GitHubRepo {
  const raw = obj(value)
  const name = clean(raw.name, 142)
  if (!isRepo(name)) throw new Error('无效的 GitHub 仓库')
  return {
    name, description: clean(raw.description, 1200), stars: count(raw.stars) ?? 0,
    forks: count(raw.forks), gain: count(raw.gain), language: clean(raw.language, 80) || undefined,
    license: clean(raw.license, 80) || undefined, updatedAt: clean(raw.updatedAt, 40) || undefined,
    branch: clean(raw.branch, 200).split('/').every((part) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..') ? clean(raw.branch, 200) : undefined,
  }
}

export async function handleGitHubRequest(request: GitHubRequest): Promise<GitHubResponse> {
  if (!request || typeof request !== 'object') throw new Error('无效的 GitHub 请求')
  const db = getDatabase()
  switch (request.op) {
    case 'list': {
      const { board, period, days, language, topic, keyword, minStars, hideGuides } = normalizeQuery(request.query)
      const query = { board, period, days, language, topic, keyword, minStars, hideGuides }
      const key = board === 'trending' ? JSON.stringify([board, period, language]) :
        JSON.stringify([board, board === 'new' ? days : '', language, topic, keyword, minStars])
      const result = await cached('github_list_cache', key, board === 'trending' ? HOUR : board === 'all' ? 6 * HOUR : 20 * 60000,
        request, async () => {
          if (board !== 'trending') {
            const response = await search(gitHubSearchQuery(query), 100)
            if (request.force) {
              for (const repo of response.data) recordGitHubRefresh(db, repo.name, repo)
            }
            return { ...response, data: response.data.sort((a, b) => b.stars - a.stars) }
          }
          const path = language ? '/' + encodeURIComponent(language.toLowerCase()) : ''
          const url = 'https://github.com/trending' + path + '?since=' + period
          const data = parseGitHubTrending(await fetchText(url, { ...FETCH, headers: { Accept: 'text/html' } }))
          if (request.force) {
            for (const repo of data) {
              const track = getGitHubTrack(db, repo.name)
              if (track) recordGitHubRefresh(db, repo.name, { ...track.repo, stars: repo.stars, forks: repo.forks ?? track.repo.forks, gain: repo.gain })
            }
          }
          return { data }
        })
      const data = result.data?.filter((repo) => {
        if (repo.stars < minStars) return false
        if (hideGuides && (guideNames.test(repo.name.split('/')[1]) || repo.topics?.includes('awesome-list'))) return false
        return board !== 'trending' || !topic || topicTerms[topic]?.test(repo.name + ' ' + repo.description)
      })
      return { ...result, data: data ?? null }
    }
    case 'readme': {
      const repo = requireRepo(request.repo)
      return cached('github_readme_cache', repo.name.toLowerCase(), DAY, request, async () => ({ data: await fetchGitHubReadme(repo) }))
    }
    case 'releases': return refreshReleases(requireRepo(request.repo), request)
    case 'metadata': {
      const repo = requireRepo(request.repo)
      return cached('github_list_cache', 'metadata:' + repo.name.toLowerCase(), HOUR, request, async () => ({
        data: await readPublicRepoPage(repo),
      }))
    }
    case 'tracks': return listGitHubTracks(db)
    case 'save-track': return saveGitHubTrack(db, requireRepo(request.repo),
      request.tags === undefined ? undefined : [...new Set(list(request.tags).map((tag) => clean(tag, 30)).filter(Boolean))].slice(0, 15),
      request.note === undefined ? undefined : clean(request.note, 3000))
    case 'remove-track':
    case 'acknowledge':
    case 'refresh-track':
    case 'brief': {
      const name = clean(request.name, 142)
      if (!isRepo(name)) throw new Error('无效的 GitHub 仓库')
      const key = name.toLowerCase()
      if (request.op === 'remove-track') {
        db.prepare('DELETE FROM github_tracked_repos WHERE key = ?').run(key)
        return null
      }
      if (request.op === 'acknowledge') {
        db.prepare("UPDATE github_tracked_repos SET unread_json = '[]' WHERE key = ?").run(key)
        return getGitHubTrack(db, key)
      }
      if (request.op === 'brief') return generateGitHubBrief(db, key)
      const track = getGitHubTrack(db, key)
      if (!track) return null
      const [metadata, releases] = await Promise.allSettled([
        readPublicRepoPage(track.repo).catch(async () => (await search('repo:' + name + ' is:public', 10))
          .data.find((candidate) => candidate.name.toLowerCase() === key)),
        refreshReleases(track.repo, { force: true }),
      ])
      const repo = metadata.status === 'fulfilled' ? metadata.value : undefined
      if (repo) recordGitHubRefresh(db, key, { ...track.repo, ...Object.fromEntries(Object.entries(repo).filter(([, value]) => value !== undefined)) })
      const releasesFailed = releases.status === 'rejected' || !['live', 'fallback'].includes(releases.value.state)
      const notice = !repo ? (releasesFailed ? 'track-all-stale' : 'track-stars-stale')
        : releasesFailed ? 'track-releases-stale' : undefined
      const problem = metadata.status === 'rejected' ? githubRequestProblem(metadata.reason)
        : releases.status === 'rejected' ? githubRequestProblem(releases.reason) : releases.value.problem
      return { data: getGitHubTrack(db, key), state: notice ? 'stale' : 'live', notice, problem }
    }
    default: throw new Error('未知的 GitHub 请求')
  }
}
