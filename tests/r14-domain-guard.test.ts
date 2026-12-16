import { describe, expect, it } from 'vitest'
import {
  EXPECTED_SOURCE_DOMAINS,
  checkSourceItemUrl,
  getExpectedDomainRule,
  guardRawItems,
} from '../electron/backend/domain-guard'
import { listRegisteredAdapters } from '../electron/backend/sources/registry'

describe('R14 domain guard · expected domains', () => {
  it('covers every registered public adapter with an explicit rule', () => {
    const adapters = listRegisteredAdapters()
    expect(adapters.length).toBeGreaterThan(20)
    for (const adapter of adapters) {
      const rule = EXPECTED_SOURCE_DOMAINS[adapter.id]
      expect(rule, adapter.id).toBeDefined()
      expect(rule!.domains.length, adapter.id).toBeGreaterThan(0)
    }
  })

  it('marks Hacker News as an explicit open-redirect external link aggregator', () => {
    const rule = getExpectedDomainRule('hn')
    expect(rule.allowExternal).toBe(true)
    expect(rule.openRedirect).toBe(true)
    expect(rule.domains).toContain('news.ycombinator.com')
    expect(checkSourceItemUrl('hn', 'https://example.org/story')).toEqual({ ok: true, host: 'example.org' })
    expect(checkSourceItemUrl('hn', 'https://news.ycombinator.com/item?id=1')).toEqual({ ok: true, host: 'news.ycombinator.com' })
  })

  it('accepts exact and subdomain matches for official adapter domains', () => {
    expect(checkSourceItemUrl('weibo', 'https://s.weibo.com/weibo?q=%23x%23').ok).toBe(true)
    expect(checkSourceItemUrl('weibo', 'https://weibo.com/123').ok).toBe(true)
    expect(checkSourceItemUrl('hn', 'https://news.ycombinator.com/item?id=1').ok).toBe(true)
    expect(checkSourceItemUrl('github', 'https://github.com/owner/repo').ok).toBe(true)
    expect(checkSourceItemUrl('thepaper', 'https://www.thepaper.cn/newsDetail_forward_1').ok).toBe(true)
    expect(checkSourceItemUrl('chinanews', 'https://www.chinanews.com.cn/gn/1.shtml').ok).toBe(true)
  })

  it('rejects hijacked domains, lookalike suffixes and non-http protocols', () => {
    expect(checkSourceItemUrl('weibo', 'https://evil.example/redirect')).toEqual({ ok: false, reason: 'unexpected_domain' })
    expect(checkSourceItemUrl('weibo', 'https://weibo.com.evil.example/x')).toEqual({ ok: false, reason: 'unexpected_domain' })
    expect(checkSourceItemUrl('weibo', 'https://notweibo.com/x')).toEqual({ ok: false, reason: 'unexpected_domain' })
    expect(checkSourceItemUrl('cls', 'https://evil-cls.cn/x')).toEqual({ ok: false, reason: 'unexpected_domain' })
    expect(checkSourceItemUrl('weibo', 'javascript:alert(1)')).toEqual({ ok: false, reason: 'protocol' })
    expect(checkSourceItemUrl('weibo', 'data:text/html,<script>alert(1)</script>')).toEqual({ ok: false, reason: 'protocol' })
    expect(checkSourceItemUrl('weibo', 'file:///etc/passwd')).toEqual({ ok: false, reason: 'protocol' })
    expect(checkSourceItemUrl('weibo', 'not a url')).toEqual({ ok: false, reason: 'invalid_url' })
    expect(checkSourceItemUrl('weibo', '')).toEqual({ ok: false, reason: 'invalid_url' })
    expect(checkSourceItemUrl('weibo', 'https://user:pass@weibo.com/x')).toEqual({ ok: false, reason: 'invalid_url' })
  })

  it('rejects localhost and private-network hosts even for open external sources', () => {
    expect(checkSourceItemUrl('weibo', 'http://127.0.0.1:8080/x')).toEqual({ ok: false, reason: 'private_host' })
    expect(checkSourceItemUrl('weibo', 'http://192.168.1.2/x')).toEqual({ ok: false, reason: 'private_host' })
    expect(checkSourceItemUrl('hn', 'http://localhost:3000/x')).toEqual({ ok: false, reason: 'private_host' })
    expect(checkSourceItemUrl('hn', 'http://[::1]/x')).toEqual({ ok: false, reason: 'private_host' })
    expect(checkSourceItemUrl('hn', 'javascript:alert(1)')).toEqual({ ok: false, reason: 'protocol' })
  })
})

describe('R14 domain guard · item filtering and counting', () => {
  it('keeps allowed items, drops hijacked/protocol items and counts blocked entries', () => {
    const items = [
      { title: 'ok-1', url: 'https://s.weibo.com/weibo?q=%23a%23' },
      { title: 'bad-domain', url: 'https://evil.example/ads' },
      { title: 'bad-protocol', url: 'javascript:alert(1)' },
      { title: 'ok-2', url: 'https://weibo.com/2' },
      { title: 'bad-private', url: 'http://127.0.0.1/feed' },
      { title: 'bad-empty', url: '' },
    ]
    const result = guardRawItems('weibo', items)
    expect(result.items.map((item) => item.title)).toEqual(['ok-1', 'ok-2'])
    expect(result.blockedDomainCount).toBe(4)
    expect(result.blocked.map((item) => item.reason).sort()).toEqual([
      'invalid_url', 'private_host', 'protocol', 'unexpected_domain',
    ])
  })

  it('reports zero blocked for a clean batch', () => {
    const result = guardRawItems('hn', [
      { title: 'a', url: 'https://example.org/a' },
      { title: 'b', url: 'https://news.ycombinator.com/item?id=2' },
    ])
    expect(result.blockedDomainCount).toBe(0)
    expect(result.items).toHaveLength(2)
  })

  it('can empty a batch when every item targets unexpected domains', () => {
    const result = guardRawItems('cls', [
      { title: 'x', url: 'https://evil.example/1' },
      { title: 'y', url: 'https://phish.test/2' },
    ])
    expect(result.items).toHaveLength(0)
    expect(result.blockedDomainCount).toBe(2)
  })
})
