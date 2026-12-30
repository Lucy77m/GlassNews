import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedSyncAccount, FeedSyncAccountInput } from '@/contracts/r21'

const stub = vi.hoisted(() => ({ bridge: {} as Record<string, unknown>, confirm: vi.fn() }))
vi.mock('@/platform/r21-bridge', () => ({ getR21Bridge: () => stub.bridge }))
vi.mock('@/lib/confirm-store', () => ({ requestConfirm: stub.confirm }))

import { FeedSyncOpmlPanel } from '@/components/settings/sections/r21/R21SourcesPanels'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

const SECRET = 'made-up-value'
let root: Root
let host: HTMLElement
let accounts: Map<string, FeedSyncAccount>
let vault: Map<string, unknown>
const saveAccount = vi.fn()
const saveSecret = vi.fn()
const deleteAccount = vi.fn()
const syncNow = vi.fn()

beforeEach(async () => {
  fixtureSystemUiLocale('zh-CN')
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const ctor of ['Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'MutationObserver']) {
    vi.stubGlobal(ctor, (window as unknown as Record<string, unknown>)[ctor] ?? class {})
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  accounts = new Map()
  vault = new Map()
  for (const mock of [saveAccount, saveSecret, deleteAccount, syncNow, stub.confirm]) mock.mockReset()
  saveAccount.mockImplementation(async (input: FeedSyncAccountInput) => {
    const account = { ...input, consecutiveFailures: 0, itemCount: 0, hasSecretConfigured: false } as FeedSyncAccount
    accounts.set(account.id, account)
    return { ok: true, account }
  })
  saveSecret.mockImplementation(async (id: string, payload: unknown) => { vault.set(id, payload); return { ok: true } })
  deleteAccount.mockImplementation(async (id: string) => { accounts.delete(id); return { ok: true } })
  stub.bridge = {
    feedSync: {
      listAccounts: async () => [...accounts.values()].map((row) => ({ ...row, hasSecretConfigured: vault.has(row.id) })),
      saveAccount, saveSecret, deleteAccount, syncNow,
    },
  }
  host = document.getElementById('root')!
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  await act(async () => { root.render(createElement(FeedSyncOpmlPanel)) })
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.unstubAllGlobals()
})

const inputs = () => [...host.querySelectorAll('input')].filter((input) => input.getAttribute('type') !== 'checkbox') as HTMLInputElement[]
const address = () => inputs().find((input) => input.getAttribute('placeholder') === 'https://rss.example.com')!
const secret = () => inputs().find((input) => input.getAttribute('type') === 'password')!
const button = (text: string) => [...host.querySelectorAll('button')].find((node) =>
  node.textContent?.includes(text) || node.getAttribute('aria-label') === text) as HTMLButtonElement
const status = () => host.querySelector('[data-feed-sync-status]')?.textContent ?? ''

async function type(input: HTMLInputElement, value: string) {
  // React watches the instance property, so the value is set the way a browser does.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
async function click(target: HTMLElement) {
  await act(async () => { target.dispatchEvent(new window.Event('click', { bubbles: true })) })
}
async function fill() {
  await type(address(), 'https://rss.example.com')
  await type(secret(), SECRET)
}

describe('R43-17 saving a sync account reports both halves', () => {
  it('clears the form only after both are saved', async () => {
    await fill()
    await click(button('保存账号'))
    expect(status()).toBe('已保存同步账号')
    expect([address().value, secret().value]).toEqual(['', ''])
    expect([...vault.keys()]).toEqual([...accounts.keys()])
  })

  it.each([
    ['refused', async () => ({ ok: false, error: '系统钥匙串不可用' })],
    ['broken', async () => { throw new Error('ipc') }],
  ])('keeps the entries and retries the same account when the credentials are %s', async (_label, fail) => {
    saveSecret.mockImplementationOnce(fail)
    await fill()
    await click(button('保存账号'))
    expect(status()).toContain('账号已保存，但凭据没有存好')
    expect(status()).not.toContain(SECRET)
    expect([address().value, secret().value]).toEqual(['https://rss.example.com', SECRET])
    expect([accounts.size, vault.size]).toEqual([1, 0])
    await click(button('保存账号'))
    expect(status()).toBe('已保存同步账号')
    expect([accounts.size, vault.size]).toEqual([1, 1])
    await fill()
    await click(button('保存账号'))
    expect(accounts.size).toBe(2)
  })

  it('stays usable when the account itself cannot be saved, and never adds it twice', async () => {
    saveAccount.mockImplementationOnce(async (input: FeedSyncAccountInput) => {
      accounts.set(input.id!, input as FeedSyncAccount)
      throw new Error('ipc')
    })
    await fill()
    await click(button('保存账号'))
    expect(status()).toBe('保存账号失败')
    expect(saveSecret).not.toHaveBeenCalled()
    expect(button('保存账号').disabled).toBe(false)
    await click(button('保存账号'))
    expect(accounts.size).toBe(1)
  })

  it('ignores a second click while saving', async () => {
    let finish!: () => void
    const save = saveAccount.getMockImplementation()!
    saveAccount.mockImplementation(async (input) => { await new Promise<void>((resolve) => { finish = resolve }); return save(input) })
    await fill()
    const target = button('保存账号')
    await act(async () => {
      target.dispatchEvent(new window.Event('click', { bubbles: true }))
      target.dispatchEvent(new window.Event('click', { bubbles: true }))
    })
    expect(target.disabled).toBe(true)
    await act(async () => { finish() })
    expect(saveAccount).toHaveBeenCalledTimes(1)
    expect(accounts.size).toBe(1)
  })
})

describe('R43-18 and 19 the list explains itself', () => {
  async function show(extra: Partial<FeedSyncAccount>) {
    await fill()
    await click(button('保存账号'))
    const [id] = accounts.keys()
    accounts.set(id, { ...accounts.get(id)!, ...extra })
    syncNow.mockResolvedValue({ ok: false, skippedReason: 'missing_secret' })
    await click(button('立即同步'))
  }

  it('shows the last failure and a readable reason for a skipped sync', async () => {
    await show({ lastError: '连接超时' })
    expect(host.textContent).toContain('上次出错：连接超时')
    expect(status()).toBe('还没有保存凭据，没有同步')
    syncNow.mockRejectedValueOnce(new Error('ipc'))
    await click(button('立即同步'))
    expect(status()).toBe('同步失败')
  })

  it.each([[3, true], [0, false]])('with %i synced groups, the delete question mentions them: %s', async (syncedGroupCount, mentioned) => {
    await show({ syncedGroupCount })
    stub.confirm.mockResolvedValue(false)
    await click(button('删除账号'))
    expect(stub.confirm.mock.calls[0][0].body.includes('3 个分组会留在本机')).toBe(mentioned)
    expect(deleteAccount).not.toHaveBeenCalled()
  })
})
