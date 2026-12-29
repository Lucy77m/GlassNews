import { act, createElement as h, type ComponentProps, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyRuleActions, emptyRuleConditions, type AutomationRule, type WebhookChannelMeta } from '@/contracts/automation'
import { createBrowserPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import type { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { NOW, dispatch, installDom, required, typeInto } from './support/desktop-shell'

let host: HTMLElement
let root: Root
let createRoot: typeof import('react-dom/client').createRoot
const noop = () => {}
const button = (name: string | RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((node) => {
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
    return typeof name === 'string' ? text === name : name.test(text)
  })
  if (!found) throw new Error('Missing button: ' + name)
  return found
}
const field = (label: RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLLabelElement>('label[for]')).find((node) => label.test(node.textContent ?? ''))
  if (!found) throw new Error('Missing field: ' + label)
  return required<HTMLInputElement>('#' + found.getAttribute('for')!.replace(/:/g, '\\:'), parent)
}
const errorOf = (control: Element) => (control.getAttribute('aria-describedby') ?? '').split(' ')
  .map((id) => document.getElementById(id)).find((node) => node?.getAttribute('role') === 'alert')?.textContent
const confirmBox = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const render = async (node: ReactNode) => {
  const { ConfirmDialogHost } = await import('@/components/common/ConfirmDialogHost')
  await act(async () => { root.render(h('div', null, node, h(ConfirmDialogHost))) })
}
const settle = () => act(async () => { await Promise.resolve() })

beforeEach(async () => {
  host = installDom().host
  createRoot = (await import('react-dom/client')).createRoot
  root = createRoot(host)
  setPlatformAdapter(createBrowserPlatformAdapter())
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.unstubAllGlobals()
})

const rule = (extra: Partial<AutomationRule> = {}): AutomationRule => ({
  id: 'rule-1', name: '重要消息', enabled: true, conditions: emptyRuleConditions(), actions: emptyRuleActions(), createdAt: NOW, updatedAt: NOW, ...extra,
})
const channel = (extra: Partial<WebhookChannelMeta> = {}): WebhookChannelMeta => ({
  id: 'wh-1', name: '值班群', type: 'generic', enabled: true, quietHoursMode: 'global', createdAt: NOW, updatedAt: NOW,
  triggers: { dailyBriefing: true, ruleMatches: true, watchedTopics: true, githubReleases: true }, ...extra,
})

describe('R31 W4 automation rule form', () => {
  const open = async (value: AutomationRule, onSave = vi.fn(), onClose = vi.fn()) => {
    const { RuleEditorModal } = await import('@/components/settings/sections/RuleEditorModal')
    await render(h(RuleEditorModal, { rule: value, isNew: true, channels: [], onSave, onClose }))
    return { onSave, onClose }
  }

  it('names the missing or wrong value next to its field and saves nothing', async () => {
    const { onSave } = await open(rule({ name: '' }))
    await dispatch('click', button('保存规则'))
    expect(errorOf(field(/规则名称/))).toBeTruthy()
    await typeInto(field(/规则名称/), '新规则')
    expect(field(/规则名称/).getAttribute('aria-invalid')).toBeNull()
    await typeInto(field(/最低热度/), '很高')
    await dispatch('click', button('保存规则'))
    expect(errorOf(field(/最低热度/))).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
    await typeInto(field(/最低热度/), '60')
    await dispatch('click', button('保存规则'))
    expect(onSave.mock.calls[0][0]).toMatchObject({ name: '新规则', conditions: { minHeatIndex: 60 } })
  })

  it('closes at once when nothing changed and asks when something did', async () => {
    const { onClose } = await open(rule())
    await dispatch('click', button('取消'))
    expect(onClose).toHaveBeenCalledOnce()
    await typeInto(field(/规则名称/), '改了名字')
    await dispatch('click', button('取消'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(confirmBox()!.textContent).toContain('没有保存')
    await dispatch('click', button('取消', confirmBox()!))
    expect(field(/规则名称/).value).toBe('改了名字')
    await dispatch('click', button('取消'))
    await dispatch('click', button('放弃修改', confirmBox()!))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('R31 W4 push channel form', () => {
  const open = async (value: WebhookChannelMeta, isNew: boolean, onSave = vi.fn(async () => true), onClose = vi.fn()) => {
    const { WebhookChannelModal } = await import('@/components/settings/sections/WebhookChannelModal')
    await render(h(WebhookChannelModal, { channel: value, isNew, onSave, onClose }))
    return { onSave, onClose }
  }

  it('checks name, address and quiet hours in place', async () => {
    const { onSave } = await open(channel({ name: '', quietHoursMode: 'custom', customQuietStart: '22:00', customQuietEnd: '08:00' }), true)
    await dispatch('click', button('保存渠道'))
    expect(errorOf(field(/渠道名称/))).toBeTruthy()
    expect(errorOf(field(/加密地址/))).toBeTruthy()
    await typeInto(field(/渠道名称/), '值班群')
    await typeInto(field(/加密地址/), 'http://example.org/hook')
    await typeInto(field(/结束/), '25:99')
    await dispatch('click', button('保存渠道'))
    expect(errorOf(field(/加密地址/))).toContain('https')
    expect(errorOf(field(/结束/))).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
    await typeInto(field(/加密地址/), 'https://example.org/hook')
    await typeInto(field(/结束/), '07:30')
    await dispatch('click', button('保存渠道'))
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('keeps an existing address when the field stays empty', async () => {
    const { onSave } = await open(channel({ hasSecretConfigured: true, maskedEndpoint: 'https://example.org/***' }), false)
    await dispatch('click', button('保存渠道'))
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'wh-1' }), undefined)
  })
})

describe('R31 W4 automation page', () => {
  const open = async (bridge: object) => {
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = bridge as typeof adapter.desktop
    setPlatformAdapter(adapter)
    const store = await import('@/settings/store')
    const { AutomationPushSection } = await import('@/components/settings/sections/AutomationPushSection')
    const settings = cloneDefaultSettings()
    settings.automation = { rules: [rule()], webhooks: [channel()] }
    act(() => store.updateSettings(() => settings))
    function Page() { return h(AutomationPushSection, { settings: store.useDesktopSettings().settings }) }
    await render(h(Page))
    return store
  }

  it('names the rule or channel before deleting it', async () => {
    const store = await open({ automationListDeliveries: async () => [], automationDeleteWebhookSecret: async () => ({ ok: true }) })
    const rules = required('[data-settings-anchor="automation-rules"]', host)
    await dispatch('click', button('删除', rules))
    expect(store.getSettingsSnapshot().settings.automation?.rules).toHaveLength(1)
    expect(confirmBox()!.textContent).toContain('重要消息')
    await dispatch('click', button('删除', confirmBox()!))
    expect(store.getSettingsSnapshot().settings.automation?.rules).toHaveLength(0)
    await dispatch('click', button('删除', required('[data-settings-anchor="automation-webhooks"]', host)))
    expect(confirmBox()!.textContent).toContain('值班群')
  })

  it('does not show a failed delivery log as an empty one', async () => {
    const automationListDeliveries = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue([])
    await open({ automationListDeliveries })
    await settle()
    const failed = required('.gn-content-state[data-kind="error"]', host)
    await dispatch('click', button('重试', failed))
    expect(host.querySelector('.gn-content-state[data-kind="error"]')).toBeNull()
    expect(automationListDeliveries).toHaveBeenCalledTimes(2)
  })
})

describe('R31 W4 mail delivery', () => {
  const open = async () => {
    const { SmtpDeliveryCard } = await import('@/components/settings/sections/r21/R21AutomationPanels')
    const store = await import('@/settings/store')
    act(() => store.updateSettings(() => cloneDefaultSettings()))
    await render(h(SmtpDeliveryCard))
    return store
  }

  it('refuses an enabled setup without server, sender and recipient, and marks unsaved edits', async () => {
    const store = await open()
    expect(host.textContent).not.toContain('未保存')
    const enabled = required<HTMLInputElement>('input[type="checkbox"]', host)
    enabled.checked = true
    await dispatch('click', enabled)
    expect(host.textContent).toContain('未保存')
    await dispatch('click', button('保存配置'))
    for (const label of [/SMTP 主机/, /发件人/, /收件人/]) expect(errorOf(field(label)), String(label)).toBeTruthy()
    await typeInto(field(/收件人/), 'reader@example.org, not-an-address')
    await dispatch('click', button('保存配置'))
    expect(errorOf(field(/收件人/))).toContain('not-an-address')
    expect(store.getSettingsSnapshot().settings.briefing.smtp?.enabled ?? false).toBe(false)
  })

  it('keeps the settings page open until the reader decides about unsaved edits', async () => {
    await open()
    const { useSettingsPanelNavigation } = await import('@/app/hooks/useSettingsPanelNavigation')
    let navigation!: ReturnType<typeof useSettingsPanelNavigation>
    const { SmtpDeliveryCard } = await import('@/components/settings/sections/r21/R21AutomationPanels')
    function Shell() {
      navigation = useSettingsPanelNavigation()
      return navigation.settingsOpen ? h(SmtpDeliveryCard) : null
    }
    await render(h(Shell))
    await act(async () => navigation.setSettingsOpen(true))
    await act(async () => navigation.setSettingsOpen(false))
    expect(navigation.settingsOpen).toBe(false)
    await act(async () => navigation.setSettingsOpen(true))
    await typeInto(field(/SMTP 主机/), 'smtp.example.org')
    await act(async () => navigation.setSettingsOpen((open) => !open))
    expect(navigation.settingsOpen).toBe(true)
    await dispatch('click', button('取消', confirmBox()!))
    expect(field(/SMTP 主机/).value).toBe('smtp.example.org')
    await act(async () => navigation.setSettingsSection('byok'))
    expect(navigation.settingsSection).not.toBe('byok')
    await dispatch('click', button('放弃修改', confirmBox()!))
    expect(navigation.settingsSection).toBe('byok')
  })
})

describe('R31 W4 settings page', () => {
  it('keeps eight settings tabs in a single scrollable row without a sidebar', async () => {
    const { SettingsOverlay: Overlay } = await import('@/components/settings/SettingsOverlay')
    const props = {
      section: 'appearance', settings: cloneDefaultSettings(), credentials: {}, storageBackend: 'local-storage', shortcutStatus: { activeAccelerator: '' },
      cluster: null, probe: null, onSectionChange: noop, onRefreshProbe: noop, onOpenContrast: noop, onClose: noop, onToast: noop, onSyncAll: noop,
      onSyncAdapter: noop, onSyncFeeds: noop, syncingAll: false, syncingAdapterId: null, syncingFeeds: false, syncStatuses: [], adapterStatuses: [],
    } as unknown as ComponentProps<typeof SettingsOverlay>
    const { document: page } = parseHTML('<html><body>' + renderToStaticMarkup(h(Overlay, props)) + '</body></html>')
    const tabs = page.querySelector('[role="tablist"]')!
    expect(tabs.classList.contains('flex-nowrap')).toBe(true)
    expect(tabs.classList.contains('overflow-x-auto')).toBe(true)
    expect(tabs.querySelectorAll('[role="tab"]')).toHaveLength(8)
  })

  it('offers "restore default" only for a shortcut that differs from its own default', async () => {
    const { ShortcutsSection } = await import('@/components/settings/sections/ShortcutsSection')
    const settings = cloneDefaultSettings()
    const view = (value: typeof settings) => render(h(ShortcutsSection, {
      settings: value, shortcutStatus: { activeAccelerator: '' }, storageBackend: 'electron-ipc', onToast: noop,
    }))
    await view(settings)
    const list = required('[data-settings-anchor="shortcuts-keymap"]', host)
    expect(Array.from(list.querySelectorAll('button')).filter((node) => node.textContent === '恢复默认')).toHaveLength(0)
    await view({ ...settings, shortcuts: { ...settings.shortcuts, keymap: { openCopilot: 'CommandOrControl+Shift+Y' } } })
    expect(Array.from(list.querySelectorAll('button')).filter((node) => /恢复/.test(node.textContent ?? '') && !/全部/.test(node.textContent ?? ''))).toHaveLength(1)
  })
})

describe('R31 W4 add forms on the settings page', () => {
  const withDesktop = (bridge: object) => {
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = bridge as typeof adapter.desktop
    setPlatformAdapter(adapter)
  }
  const leave = async () => {
    const { leaveUnsaved } = await import('@/lib/unsaved-guard')
    const left = vi.fn()
    await act(async () => leaveUnsaved(left))
    return left
  }

  it('puts the model service error next to the field that caused it', async () => {
    const { ProviderListSection } = await import('@/components/settings/sections/byok/ProviderListSection')
    await render(h(ProviderListSection, { settings: cloneDefaultSettings(), credentials: {}, storageBackend: 'local-storage', onToast: noop }))
    await dispatch('click', button('添加模型服务'))
    await dispatch('click', button('确认添加'))
    expect(errorOf(field(/新模型服务名称/))).toBeTruthy()
    expect(errorOf(field(/新模型服务接口地址/))).toBeTruthy()
    await typeInto(field(/新模型服务名称/), '本地服务')
    expect(errorOf(field(/新模型服务名称/))).toBeUndefined()
    expect(await leave()).not.toHaveBeenCalled()
    expect(confirmBox()).not.toBeNull()
  })

  it('checks a custom feed address in place and warns before it is lost', async () => {
    const { CustomRssSubscriptions } = await import('@/components/settings/sections/sources/CustomRssSubscriptions')
    await render(h(CustomRssSubscriptions, { sources: cloneDefaultSettings().sources, onSyncFeeds: noop, syncingFeeds: false, syncStatuses: [], probing: false }))
    expect(await leave()).toHaveBeenCalledOnce()
    const address = required<HTMLInputElement>('input[type="url"]', host)
    await typeInto(address, 'not a url')
    await dispatch('click', button(/添加订阅/))
    expect(address.getAttribute('aria-invalid')).toBe('true')
    expect(errorOf(address)).toBeTruthy()
    expect(await leave()).not.toHaveBeenCalled()
  })

  it('asks for the name and the words of a search watch before calling the backend', async () => {
    const create = vi.fn(async () => ({ ok: true }))
    Object.assign(window, { glassNewsDesktop: { r20: { searchWatch: { list: async () => [], listApiKeyStatus: async () => [], create } } } })
    const { SearchWatchPanel } = await import('@/components/settings/sections/sources/SearchWatchPanel')
    await render(h(SearchWatchPanel))
    await dispatch('click', button('添加搜索追踪'))
    expect(errorOf(field(/追踪名称/))).toBeTruthy()
    expect(errorOf(field(/搜索关键词/))).toBeTruthy()
    expect(create).not.toHaveBeenCalled()
  })

  it('shows page watches that could not be read as a failure and names one before deleting it', async () => {
    const watch = { id: 'w1', name: '公告页', pageUrl: 'https://example.org/news', enabled: true, itemCount: 3 }
    const list = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue([watch])
    const remove = vi.fn(async () => undefined)
    Object.assign(window, { glassNewsDesktop: { r20: { webWatch: { list, remove } } } })
    const { WebWatchList } = await import('@/components/settings/sections/sources/WebWatchList')
    await render(h(WebWatchList, { version: 0 }))
    await settle()
    await dispatch('click', button('重试', required('.gn-content-state[data-kind="error"]', host)))
    await settle()
    expect(host.textContent).toContain('公告页')
    await dispatch('click', button('删除'))
    expect(confirmBox()?.textContent).toContain('公告页')
    expect(remove).not.toHaveBeenCalled()
    await dispatch('click', button('删除', confirmBox()!))
    await settle()
    expect(remove).toHaveBeenCalledExactlyOnceWith('w1')
  })

  it('shows a local usage figure that could not be read as a failure with a retry', async () => {
    const getStats = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue({
      totalBytes: 1048576, dbBytes: 1048576, counts: { sources: 1, topics: 1, articleCache: 0, readItems: 0 },
      conflicts: [{ legacy: 'old-1', title: '旧资料', candidates: [{ id: 'topic-1', title: '新议题' }] }],
    })
    const resolveTopic = vi.fn(async () => undefined)
    withDesktop({ storage: { getStats, resolveTopic } })
    const { StorageMaintenanceSection } = await import('@/components/settings/sections/optics/StorageMaintenanceSection')
    await render(h(StorageMaintenanceSection, { settings: cloneDefaultSettings(), onToast: noop }))
    await settle()
    await dispatch('click', button('重试', required('.gn-content-state[data-kind="error"]', host)))
    await settle()
    expect(host.querySelector('.gn-content-state[data-kind="error"]')).toBeNull()
    await dispatch('click', button(/新议题/))
    expect(resolveTopic).not.toHaveBeenCalled()
    expect(confirmBox()!.textContent).toContain('旧资料')
    await dispatch('click', button('关联', confirmBox()!))
    expect(resolveTopic).toHaveBeenCalledExactlyOnceWith('old-1', 'topic-1')
  })
})
