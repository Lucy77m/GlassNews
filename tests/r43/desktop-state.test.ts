import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { act, createElement as h } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitHubRepo, GitHubTrack } from '@/contracts/github'
import type { ProgressEvidence, TopicProgress } from '@/contracts/progress'
import { tr } from '@/i18n/runtime'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { GitHubView } from '@/views/github/GitHubView'
import { ProgressWorkspace } from '@/views/pulse/ProgressWorkspace'
import * as offline from '../../electron/backend/offline-media'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'
import { buttonByText, dispatch, installDom } from '../r31/support/desktop-shell'
import { openWorkbench } from './fixtures'

vi.mock('electron', () => ({ app: { getPath: () => join(tmpdir(), 'glassnews-r43-desktop-state') } }))

let host: HTMLElement
let root: Root
const settle = (ms = 300) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function mountDom() {
  host = installDom().host
  vi.useFakeTimers()
  fixtureSystemUiLocale('zh-CN')
  root = (await import('react-dom/client')).createRoot(host)
}
async function unmountDom() {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
}

describe('R43-28 new releases of tracked repositories', () => {
  const repo = (name: string): GitHubRepo => ({ name, stars: 1, forks: 1, gain: 1, description: '', license: 'MIT', language: 'Go' })
  const release = (id: number) => ({ id: String(id), title: 'v' + id, url: 'https://example.org/' + id, date: '2026-12-29T00:00:00Z', notes: '' })
  const track = (name: string, ids: number[]) => ({ repo: repo(name), unread: ids.map(release), tags: [], note: '', stars: [] }) as unknown as GitHubTrack
  let tracks: GitHubTrack[]
  let hold: Promise<void> | undefined
  const shown = () => Array.from(host.querySelectorAll('button')).map((node) => node.textContent ?? '').filter((text) => / · v\d/.test(text)).map((text) => text.trim())

  beforeEach(async () => {
    await mountDom()
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    tracks = [track('Edition/Alpha', [1, 2, 3]), track('Edition/Beta', [4])]
    hold = undefined
    const request = vi.fn(async (input: { op: string; name?: string; repo?: GitHubRepo; cacheOnly?: boolean }) => {
      if (input.op === 'tracks') {
        const answer = structuredClone(tracks)
        if (hold) await hold
        return answer
      }
      if (input.op === 'save-track') {
        const added = track(input.repo!.name, [9])
        tracks = [...tracks, added]
        return added
      }
      if (input.op === 'remove-track') { tracks = tracks.filter((item) => item.repo.name !== input.name); return null }
      if (input.op === 'acknowledge') {
        tracks = tracks.map((item) => (item.repo.name === input.name ? { ...item, unread: [] } : item))
        return tracks.find((item) => item.repo.name === input.name) ?? null
      }
      if (input.op === 'releases') return { state: 'live', data: [] }
      if (input.op === 'metadata') return { state: 'live', data: input.repo }
      if (input.cacheOnly) return { state: 'cache', data: null }
      if (input.op === 'list') return { state: 'live', data: [repo('Edition/Alpha'), repo('Edition/Beta')] }
      if (input.op === 'readme') return { state: 'live', data: { blocks: [], source: 'https://example.org/readme' } }
      return null
    })
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = { platform: 'win32', github: request } as unknown as typeof adapter.desktop
    // The old strip read this once and never again.
    Object.assign(window, { glassNewsDesktop: { r23: { github: { releaseHighlights: async () => tracks.flatMap((item) =>
      item.unread.slice(0, 2).map((entry) => ({ key: item.repo.name.toLowerCase(), fullName: item.repo.name, tag: entry.title }))) } } } })
    setPlatformAdapter(adapter)
  })
  afterEach(unmountDom)
  const render = () => act(async () => root.render(h(GitHubView, {
    language: '', topic: '', collapsed: false, suppressed: false, settings: cloneDefaultSettings(), onOpenPatSettings: () => {},
  })))

  it('lists two per repository, opens the right one and drops it once it is no longer tracked', async () => {
    await render()
    await settle()
    expect(shown()).toEqual(['Edition/Alpha · v1', 'Edition/Alpha · v2', 'Edition/Beta · v4'])
    await dispatch('click', buttonByText('Edition/Beta · v4', host))
    await settle()
    await dispatch('click', buttonByText('标为已读', host))
    await settle()
    expect(shown()).toEqual(['Edition/Alpha · v1', 'Edition/Alpha · v2'])
    await dispatch('click', buttonByText('Edition/Alpha · v1', host))
    await settle()
    await dispatch('click', buttonByText('取消追踪', host))
    await settle()
    expect(tracks.map((item) => item.repo.name)).toEqual(['Edition/Beta'])
    expect(shown()).toEqual([])
  })

  it('does not let the first, late list undo a repository tracked meanwhile', async () => {
    tracks = []
    let arrive = () => {}
    hold = new Promise((resolve) => { arrive = resolve })
    await render()
    await settle()
    await dispatch('click', buttonByText('Edition/Alpha', host))
    await settle()
    await dispatch('click', Array.from(host.querySelectorAll('button[aria-pressed="false"]')).filter((node) => node.textContent?.trim() === '本地追踪').at(-1)!)
    await settle()
    expect(shown()).toEqual(['Edition/Alpha · v9'])
    hold = undefined
    await act(async () => { arrive() })
    await settle()
    expect(shown()).toEqual(['Edition/Alpha · v9'])
  })
})

describe('R43-29 and R43-37 progress list', () => {
  const topic = (id: number): TopicProgress => ({
    topicId: 'topic-' + id, headline: '专题 ' + id, version: 1000 - id, latestAt: '2026-12-30T00:00:00Z',
    newSources: 1, updates: 0, rankPeaks: 0, sourceCount: 2, observations: 1, history: [],
  }) as unknown as TopicProgress
  const evidence = (id: string): ProgressEvidence => ({
    seq: 1, sourceId: 's-' + id, label: '来源', kind: 'new-source', observedAt: '2026-12-30T00:00:00Z', title: '记录 ' + id,
    url: 'https://example.org/' + id, excluded: false,
  }) as unknown as ProgressEvidence
  let total = 0
  let getEvidence: ReturnType<typeof vi.fn>
  const rows = () => Array.from(host.querySelectorAll<HTMLButtonElement>('aside li button'))
  const panel = () => host.querySelector('section[aria-label]')!.textContent ?? ''
  const named = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)

  beforeEach(async () => {
    await mountDom()
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    total = 3
    getEvidence = vi.fn(async (id: string) => [evidence(id)])
    const listCatchUp = async ({ before }: { before?: number }) => Array.from({ length: total }, (_, index) => topic(index))
      .filter((item) => before === undefined || item.version < before).slice(0, 50)
    Object.assign(window, { glassNewsDesktop: { progress: {
      listCatchUp, getProgressEvidence: getEvidence, acknowledgeProgress: async () => {}, setEvidenceExclusion: async () => {},
      getTrendSeries: async () => ({ buckets: [] }),
    } } })
    setPlatformAdapter(createBrowserPlatformAdapter())
  })
  afterEach(unmountDom)
  const render = () => act(async () => root.render(h(ProgressWorkspace, {
    settings: cloneDefaultSettings(), mode: 'catch-up', savedUrls: new Set<string>(), onSave: () => {},
  })))

  it('keeps the records when the same topic is pressed again', async () => {
    await render()
    await dispatch('click', rows()[0])
    expect(panel()).toContain('记录 topic-0')
    await dispatch('click', rows()[0])
    expect(panel()).toContain('记录 topic-0')
    expect(getEvidence).toHaveBeenCalledTimes(1)
  })

  it('waits before it says there is nothing, and never shows another topic\'s records', async () => {
    const waiting = new Map<string, (value: ProgressEvidence[]) => void>()
    getEvidence.mockImplementation((id: string) => new Promise((resolve) => { waiting.set(id, resolve) }))
    const missing = tr('pulse.r16.missing')
    await render()
    await dispatch('click', rows()[0])
    expect(panel()).not.toContain(missing)
    await dispatch('click', rows()[1])
    await act(async () => { waiting.get('topic-1')!([evidence('topic-1')]) })
    await act(async () => { waiting.get('topic-0')!([evidence('topic-0')]) })
    expect(panel()).toContain('记录 topic-1')
    expect(panel()).not.toContain('记录 topic-0')
    await dispatch('click', rows()[2])
    expect(panel()).not.toContain(missing)
    await act(async () => { waiting.get('topic-2')!([]) })
    expect(panel()).toContain(missing)
  })

  it('offers another try when a topic cannot be read', async () => {
    getEvidence.mockRejectedValueOnce(new Error('busy'))
    await render()
    await dispatch('click', rows()[0])
    expect(panel()).toContain('没有读出来')
    await dispatch('click', buttonByText('重试', host.querySelector('section[aria-label]')!))
    expect(panel()).toContain('记录 topic-0')
  })

  it.each([[49, false], [50, true], [51, true]])('pages %i topics', async (count, more) => {
    total = count
    await render()
    expect(rows().length).toBe(Math.min(count, 50))
    expect(Boolean(named('查看更早一批'))).toBe(more)
    expect(named('回到最新一批')).toBeNull()
    if (count !== 51) return
    const list = host.querySelector('aside')!
    list.scrollTop = 900
    named('查看更早一批')!.focus()
    await dispatch('click', named('查看更早一批')!)
    expect(rows().map((node) => node.textContent)).toHaveLength(1)
    expect(rows()[0].textContent).toContain('专题 50')
    expect(list.scrollTop).toBe(0)
    expect(document.activeElement).toBe(list)
    expect(named('查看更早一批')).toBeNull()
    await dispatch('click', named('回到最新一批')!)
    expect(rows().length).toBe(50)
  })
})

describe('R43-30 offline saves in the main process', () => {
  const PAGE = 'https://news.example.com/story'
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
  let db: DatabaseSync
  let dir: string
  let release: Array<() => void>
  const fetcher = (async (input: string | URL) => {
    await new Promise<void>((resolve) => { release.push(resolve) })
    return Object.assign(new Response(PNG, { headers: { 'content-type': 'image/png' } }), { url: String(input) })
  }) as unknown as NonNullable<Parameters<typeof offline.cacheArticleOffline>[1]>['fetcher']
  const save = (extra = {}) => offline.cacheArticleOffline({ url: PAGE, title: '报道' }, { db, offlineMediaDir: dir, fetcher, ...extra })
  const row = () => db.prepare('SELECT offline_pinned AS pinned, pin_owner AS owner FROM article_cache').get() as { pinned: number; owner: string }
  const reached = async (count: number) => { while (release.length < count) await new Promise((resolve) => setTimeout(resolve, 1)) }

  beforeEach(() => {
    db = openWorkbench()
    dir = mkdtempSync(join(tmpdir(), 'gn-r43-offline-'))
    release = []
    db.prepare(`INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, excerpt, status, fetched_at)
      VALUES ('seed', ?, '报道', ?, '正文', '', 'ok', '2026-12-30T00:00:00Z')`)
      .run(PAGE, JSON.stringify([{ type: 'image', proxyUrl: 'https://img.example.com/a.png', originalUrl: 'https://img.example.com/a.png', alt: '' }]))
  })
  afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

  it('does not pin an article that was removed while it was being saved', async () => {
    const pending = save()
    await reached(1)
    offline.unpinArticleOffline(PAGE, { db })
    release[0]()
    const result = await pending
    expect(result.ok).toBe(false)
    expect(row().pinned).toBe(0)
    expect(readdirSync(dir).filter((name) => name.includes('.tmp-'))).toEqual([])
  })

  it('lets the second save finish after the first was removed', async () => {
    const first = save()
    await reached(1)
    offline.unpinArticleOffline(PAGE, { db })
    const second = save()
    await reached(2)
    release.forEach((go) => go())
    expect((await first).ok).toBe(false)
    expect((await second).ok).toBe(true)
    expect(row()).toEqual({ pinned: 1, owner: 'user' })
  })

  it('leaves a briefing its own copy', async () => {
    db.prepare("INSERT INTO daily_briefings (date_key, generated_at, payload_json) VALUES ('2026-12-30', '2026-12-30T00:00:00Z', '{}')").run()
    const briefing = save({ briefingDate: '2026-12-30' })
    await reached(1)
    offline.unpinArticleOffline(PAGE, { db })
    release[0]()
    expect((await briefing).ok).toBe(true)
    expect(row()).toEqual({ pinned: 1, owner: 'briefing' })
  })

  it('settles saves the last run never finished by what is on disk', async () => {
    const hash = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 24)
    const add = db.prepare(`INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, excerpt, status, fetched_at, offline_pinned, pin_owner)
      VALUES (?, ?, '', '[]', '正文', '', 'ok', '2026-12-30T00:00:00Z', ?, ?)`)
    const at = (name: string) => 'https://news.example.com/' + name
    add.run(hash(at('kept')), at('kept'), 1, 'user')
    add.run(hash(at('briefing')), at('briefing'), 1, 'briefing')
    add.run(hash(at('unpinned')), at('unpinned'), 0, 'user')
    const running = save()
    await reached(1)
    const names = ['kept', 'briefing', 'unpinned', 'absent']
    const workspace = { keep: true, savedArticles: [
      ...names.map((name) => ({ url: at(name), offlineStatus: 'saving' })), { url: PAGE, offlineStatus: 'saving' },
      { url: at('old'), offlineStatus: 'ready' },
    ] }
    const settled = offline.settleInterruptedOfflineSaves(workspace, () => db)
    expect(settled.savedArticles.map((item) => item.offlineStatus)).toEqual(['ready', 'failed', 'failed', 'failed', 'saving', 'ready'])
    expect(settled.keep).toBe(true)
    release[0]()
    await running
    const untouched = { savedArticles: [{ url: PAGE, offlineStatus: 'ready' }] }
    expect(offline.settleInterruptedOfflineSaves(untouched, () => { throw new Error('not needed') })).toBe(untouched)
  })
})
