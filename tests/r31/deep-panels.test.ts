import { act, createElement as h, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleCommentsResult, CommentPlatformId, CommentSourceResult, ExternalComment } from '@/contracts/r22'
import type { DebateSession } from '@/contracts/glassnews'
import { buttonByText, dispatch, installDom, makeCluster, makeSource, NOW, required, typeInto } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

let host: HTMLElement
let root: Root
const render = (node: ReactNode) => act(async () => root.render(node))
const click = (text: string, parent: ParentNode = host) => dispatch('click', buttonByText(text, parent))

beforeEach(async () => {
  host = installDom().host
  root = (await import('react-dom/client')).createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W5 comments panel', () => {
  const comment = (id: string, platform: CommentPlatformId, platformLabel: string, likeCount: number, parentId?: string): ExternalComment => ({
    id, platform, platformLabel, externalId: id, author: '读者' + id, body: '评论正文 ' + id, publishedAt: NOW, likeCount, replyCount: 0,
    depth: parentId ? 1 : 0, ...(parentId ? { parentId } : {}),
  })
  const source = (platform: CommentPlatformId, platformLabel: string, status: CommentSourceResult['status']): CommentSourceResult => ({
    platform, platformLabel, status, role: 'primary', comments: [], totalCount: 1, truncated: false, fromCache: false, fetchedAt: NOW,
    sourceUrl: 'https://example.org/' + platform,
  })
  const loaded: ArticleCommentsResult = {
    ok: true, scope: 'article', targetId: 'x', url: 'https://example.org/a', title: '文章', totalCount: 4, fromCache: false, fetchedAt: NOW,
    sources: [source('v2ex', 'V2EX', 'ok'), source('weibo', '微博', 'login_wall')],
    comments: [comment('甲', 'v2ex', 'V2EX', 2), comment('乙', 'hackernews', 'Hacker News', 90), comment('丙', 'v2ex', 'V2EX', 5), comment('丁', 'v2ex', 'V2EX', 0, '甲')],
  }
  const fetchArticle = vi.fn()
  const mount = async () => {
    Object.assign(window, { glassNewsDesktop: { r22: { comments: { fetchArticle, fetchTopic: vi.fn() } } } })
    const { ExternalCommentsPanel } = await import('@/components/comments/ExternalCommentsPanel')
    await render(h(ExternalCommentsPanel, { scope: 'article', article: { url: 'https://example.org/a', title: '文章' } }))
    await dispatch('click', required('button', host))
  }
  const order = () => ['甲', '乙', '丙', '丁'].filter((id) => host.textContent!.includes('评论正文 ' + id))
    .sort((a, b) => host.textContent!.indexOf('评论正文 ' + a) - host.textContent!.indexOf('评论正文 ' + b))

  it('nests replies, sorts by likes and narrows by platform and word', async () => {
    fetchArticle.mockResolvedValue(loaded)
    await mount()
    expect(order()).toHaveLength(3)
    await click('回复', required('ul', host))
    expect(order().indexOf('丁')).toBe(order().indexOf('甲') + 1)
    await click('最高赞')
    expect(order()).toEqual(['乙', '丙', '甲', '丁'])
    await click('Hacker News', required('[role="group"]', host))
    expect(order()).toEqual(['乙'])
    await dispatch('click', required('[role="group"] button', host))
    await typeInto(required<HTMLInputElement>('input[type="search"]', host), '丙')
    expect(order()).toEqual(['丙'])
  })

  it('shows a login wall as a login wall and a failed load as a failure', async () => {
    fetchArticle.mockResolvedValue(loaded)
    await mount()
    expect(host.textContent).toContain('微博')
    expect(host.querySelector('details')!.textContent).toContain('V2EX')
    fetchArticle.mockRejectedValue(new Error('offline'))
    await click('刷新')
    expect(required('[role="status"]', host).textContent).toBeTruthy()
    expect(order()).toHaveLength(3)
  })
})

describe('R31 W5 research view', () => {
  const cluster = { ...makeCluster('topic', '储能政策讨论', 80), sources: [makeSource('src_one', '第一条来源'), makeSource('src_two', '第二条来源')] }
  const debate: DebateSession = {
    id: 'debate-topic', clusterId: 'topic', modelUsed: '本地演示', durationMs: 1200, createdAt: NOW, isDemo: true,
    messages: [
      { id: 'm1', observerRole: 'skeptic', observerName: '质疑者', stanceTag: '存疑', content: '成本口径不一 [src_one]', citedSourceIds: ['src_two'], round: 1 },
      { id: 'm2', observerRole: 'public', observerName: '读者', stanceTag: '中立', replyToMessageId: 'm1', content: '需要更多数据', citedSourceIds: [], round: 2 },
    ],
    verdict: { consensus: ['需要统一口径'], coreDivergences: ['成本'], branches72h: [{ title: '发布细则', probabilityRange: '40–60%', triggerSignal: '公告', outcomeSummary: '' }] },
    suggestedCapsules: [{ claim: '细则三日内发布', dueAt: NOW, checkCriteria: '官网公告' }, { claim: '价格下调', dueAt: NOW, checkCriteria: '公开报价' }],
  }
  const mount = async () => {
    const { DebateView } = await import('@/views/debate/DebateView')
    const noop = () => {}
    await render(h(DebateView, { clusters: [cluster], cluster, debate, onSelectCluster: noop, onResetDomain: noop, onSaveCapsule: noop }))
  }

  it('jumps from a citation to the source text beside it', async () => {
    await mount()
    expect(host.textContent).toContain('需要统一口径')
    await dispatch('click', required('button[data-source-id="src_one"]', host))
    expect(required('article[data-source-id="src_one"]', host).className).toContain('ring-1')
    expect(required('article[data-source-id="src_two"]', host).className).not.toContain('ring-1')
  })

  it('records the forecast that is selected and steps through the others', async () => {
    await mount()
    const picked = () => required('.gn-pick-row[aria-pressed="true"]', host).textContent
    expect(picked()).toContain('细则三日内发布')
    await dispatch('click', required('button[aria-label="下一条预测"]', host))
    expect(picked()).toContain('价格下调')
    expect(host.textContent).toContain('2/2')
  })

  it('marks a demonstration answer as a demonstration', async () => {
    await mount()
    const before = host.querySelectorAll('article').length
    await typeInto(required<HTMLInputElement>('input[type="text"]', host), '谁来承担成本？')
    await dispatch('keydown', required('input[type="text"]', host), { key: 'Enter' })
    expect(host.querySelectorAll('article')).toHaveLength(before + 2)
    expect(host.textContent).toContain('谁来承担成本？')
    expect(host.textContent).toContain('模拟演示')
  })
})
