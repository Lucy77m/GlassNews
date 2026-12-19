import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertResolvedPublicHost,
  clearDnsGuardCache,
  isBlockedResolvedAddress,
  setDnsGuardLookupForTests,
  type DnsLookup,
  type DnsResolvedAddress,
} from '../../electron/backend/dns-guard'
import { fetchResponseText } from '../../electron/backend/net-client'

function makeLookup(table: Record<string, string[] | 'throw' | 'hang'>) {
  const calls: string[] = []
  const lookup: DnsLookup = async (hostname): Promise<DnsResolvedAddress[]> => {
    calls.push(hostname)
    const entry = table[hostname]
    if (entry === 'throw') throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
    if (entry === 'hang') return await new Promise<DnsResolvedAddress[]>(() => {})
    const addresses = entry ?? []
    return addresses.map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    }))
  }
  return { lookup, calls }
}

afterEach(() => {
  setDnsGuardLookupForTests(null)
  clearDnsGuardCache()
  vi.restoreAllMocks()
})

describe('R27 S-02 · resolved-host SSRF guard', () => {
  it('rejects domains resolving to loopback, link-local metadata and IPv4-mapped loopback', async () => {
    const { lookup } = makeLookup({
      'loop.example': ['127.0.0.1'],
      'loop2.example': ['127.0.0.2'],
      'meta.example': ['169.254.169.254'],
      'mapped.example': ['::ffff:127.0.0.1'],
      'mapped-meta.example': ['::ffff:169.254.169.254'],
      'zero.example': ['0.0.0.0'],
      'v6loop.example': ['::1'],
      'v6link.example': ['fe80::1'],
      'v6zero.example': ['::'],
    })
    for (const host of [
      'loop.example',
      'loop2.example',
      'meta.example',
      'mapped.example',
      'mapped-meta.example',
      'zero.example',
      'v6loop.example',
      'v6link.example',
      'v6zero.example',
    ]) {
      await expect(assertResolvedPublicHost(host, { lookup }), host).rejects.toThrow(/私有网络/)
    }
  })

  it('rejects mixed A records when any address is blocked', async () => {
    const { lookup } = makeLookup({
      'mixed.example': ['93.184.216.34', '10.0.0.8', '127.0.0.1'],
    })
    await expect(assertResolvedPublicHost('mixed.example', { lookup })).rejects.toThrow(/私有网络/)
  })

  it('allows RFC1918, CGNAT and Clash fake-ip ranges for Clash fake-ip/TUN compatibility', async () => {
    const { lookup } = makeLookup({
      'fakeip.example': ['198.18.0.5'],
      'lan.example': ['10.0.0.8'],
      'tailnet.example': ['100.64.0.12'],
      'mapped-lan.example': ['::ffff:192.168.1.9'],
    })
    for (const host of ['fakeip.example', 'lan.example', 'tailnet.example', 'mapped-lan.example']) {
      await expect(assertResolvedPublicHost(host, { lookup }), host).resolves.toBeUndefined()
    }
  })

  it('allows DNS failures and timeouts so fetch reports the real network error', async () => {
    const { lookup, calls } = makeLookup({
      'missing.example': 'throw',
      'slow.example': 'hang',
    })
    await expect(assertResolvedPublicHost('missing.example', { lookup })).resolves.toBeUndefined()
    await expect(assertResolvedPublicHost('missing.example', { lookup })).resolves.toBeUndefined()
    expect(calls.filter((host) => host === 'missing.example')).toHaveLength(2)
    await expect(
      assertResolvedPublicHost('slow.example', { lookup, timeoutMs: 20 }),
    ).resolves.toBeUndefined()
  })

  it('skips local DNS resolution entirely on the proxy route', async () => {
    const { lookup, calls } = makeLookup({ 'loop.example': ['127.0.0.1'] })
    await expect(
      assertResolvedPublicHost('loop.example', { lookup, route: 'proxy' }),
    ).resolves.toBeUndefined()
    expect(calls).toHaveLength(0)
  })

  it('allows loopback only with explicit allowLoopback and still blocks metadata', async () => {
    const { lookup } = makeLookup({
      'local.example': ['127.0.0.1'],
      'meta.example': ['169.254.169.254'],
    })
    await expect(
      assertResolvedPublicHost('local.example', { lookup, allowLoopback: true }),
    ).resolves.toBeUndefined()
    await expect(
      assertResolvedPublicHost('meta.example', { lookup, allowLoopback: true }),
    ).rejects.toThrow(/私有网络/)
    await expect(assertResolvedPublicHost('localhost')).rejects.toThrow(/私有网络/)
    await expect(assertResolvedPublicHost('localhost', { allowLoopback: true })).resolves.toBeUndefined()
    await expect(assertResolvedPublicHost('127.0.0.1')).rejects.toThrow(/私有网络/)
    await expect(assertResolvedPublicHost('127.0.0.1', { allowLoopback: true })).resolves.toBeUndefined()
  })

  it('checks literal IP and metadata hosts with the existing url-safety rules', async () => {
    for (const blocked of [
      '127.0.0.1',
      '127.0.0.2',
      '169.254.169.254',
      '0.0.0.0',
      '::',
      '::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      'metadata.google.internal',
    ]) {
      await expect(assertResolvedPublicHost(blocked), blocked).rejects.toThrow(/私有网络/)
    }
    expect(isBlockedResolvedAddress('::ffff:169.254.169.254')).toBe(true)
    expect(isBlockedResolvedAddress('::ffff:198.18.0.5')).toBe(false)
    expect(isBlockedResolvedAddress('10.0.0.8')).toBe(false)
    expect(isBlockedResolvedAddress('100.64.0.1')).toBe(false)
    expect(isBlockedResolvedAddress('198.18.0.5')).toBe(false)
    for (const allowed of ['8.8.8.8', '198.18.0.5', '10.0.0.8', '100.64.0.1', '::ffff:8.8.8.8']) {
      await expect(assertResolvedPublicHost(allowed), allowed).resolves.toBeUndefined()
    }
  })

  it('caches successful resolutions for 60s and never caches failures', async () => {
    let current = 1_000_000
    const now = () => current
    const { lookup, calls } = makeLookup({
      'public.example': ['93.184.216.34'],
      'missing.example': 'throw',
    })
    await assertResolvedPublicHost('public.example', { lookup, now })
    await assertResolvedPublicHost('public.example', { lookup, now })
    expect(calls.filter((host) => host === 'public.example')).toHaveLength(1)
    current += 60_001
    await assertResolvedPublicHost('public.example', { lookup, now })
    expect(calls.filter((host) => host === 'public.example')).toHaveLength(2)

    await assertResolvedPublicHost('missing.example', { lookup, now })
    await assertResolvedPublicHost('missing.example', { lookup, now })
    expect(calls.filter((host) => host === 'missing.example')).toHaveLength(2)
  })

  it('blocks a redirect whose second hop resolves to loopback', async () => {
    setDnsGuardLookupForTests(async (hostname) => {
      if (hostname === 'public.example') return [{ address: '93.184.216.34', family: 4 }]
      if (hostname === 'rebind.example') return [{ address: '127.0.0.1', family: 4 }]
      return []
    })
    const fetchImpl = vi.fn(async (_input: unknown, _init?: RequestInit) =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://rebind.example/private' },
      }),
    )
    await expect(
      fetchResponseText('https://public.example/start', { fetchImpl, retries: 0 }),
    ).rejects.toThrow(/私有网络/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' })
  })

  it('blocks a redirect from a public host to a loopback literal', async () => {
    setDnsGuardLookupForTests(async () => [{ address: '93.184.216.34', family: 4 }])
    const fetchImpl = vi.fn(async (_input: unknown, _init?: RequestInit) =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      }),
    )
    await expect(
      fetchResponseText('https://public.example/start', { fetchImpl, retries: 0 }),
    ).rejects.toThrow(/私有网络/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
