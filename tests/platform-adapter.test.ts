import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceV1 } from '@/contracts/workspace'
import {
  createBrowserPlatformAdapter,
  createElectronPlatformAdapter,
  resetPlatformAdapter,
  type GlassNewsDesktopBridge,
} from '@/platform'
import { dismissToast, getToast } from '@/lib/toast-store'
import { cloneDefaultSettings } from '@/settings/defaults'

const ROOT_DIR = resolve(__dirname, '..')
const SRC_DIR = join(ROOT_DIR, 'src')
const PLATFORM_DIR = join(SRC_DIR, 'platform')
const ENV_FILE = join(SRC_DIR, 'env.d.ts')

function collectTsFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (full === PLATFORM_DIR) continue
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

function installMockLocalStorage() {
  const store = new Map<string, string>()
  const mockStorage: Storage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return [...store.keys()][index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, value)
    },
  }
  vi.stubGlobal('localStorage', mockStorage)
  return store
}

describe('PlatformAdapter isolation, security, and desktop decoupling', () => {
  afterEach(() => {
    resetPlatformAdapter()
    vi.unstubAllGlobals()
  })

  it('isolates desktop preview and mobile storage keys cleanly by prefix', async () => {
    const store = installMockLocalStorage()
    const desktopPreview = createBrowserPlatformAdapter({
      runtime: 'browser',
      storagePrefix: 'glassnews',
    })
    const mobileWeb = createBrowserPlatformAdapter({
      runtime: 'mobile-web',
      storagePrefix: 'glassnews.mobile',
    })

    const desktopSettings = cloneDefaultSettings()
    desktopSettings.appearance.paperTheme = 'newsprint-burgundy'
    const mobileSettings = cloneDefaultSettings()
    mobileSettings.appearance.paperTheme = 'stone-pine'

    desktopPreview.settings.saveSyncCache(desktopSettings)
    mobileWeb.settings.saveSyncCache(mobileSettings)

    const wsDesktop = { version: 1, updatedAt: '2026-12-13T00:00:00.000Z' } as WorkspaceV1
    const wsMobile = { version: 1, updatedAt: '2026-12-13T01:00:00.000Z' } as WorkspaceV1
    await desktopPreview.workspace.save(wsDesktop)
    await mobileWeb.workspace.save(wsMobile)

    expect(store.has('glassnews.settings.v1')).toBe(true)
    expect(store.has('glassnews.mobile.settings.v1')).toBe(true)
    expect(desktopPreview.settings.loadSyncCache()?.appearance.paperTheme).toBe('newsprint-burgundy')
    expect(mobileWeb.settings.loadSyncCache()?.appearance.paperTheme).toBe('stone-pine')
    expect((await desktopPreview.workspace.load())?.updatedAt).toBe('2026-12-13T00:00:00.000Z')
    expect((await mobileWeb.workspace.load())?.updatedAt).toBe('2026-12-13T01:00:00.000Z')

    expect(mobileWeb.capabilities.hasLiquidGlass).toBe(false)
    expect(mobileWeb.capabilities.hasGlobalShortcut).toBe(false)
    expect(desktopPreview.capabilities.hasLiquidGlass).toBe(true)
  })

  it('never writes plaintext API keys to localStorage in browser/mobile adapter', async () => {
    const store = installMockLocalStorage()
    const mobileWeb = createBrowserPlatformAdapter({
      runtime: 'mobile-web',
      storagePrefix: 'glassnews.mobile',
    })

    const emptyRes = await mobileWeb.credentials.save('openai', '   ')
    expect(emptyRes.ok).toBe(false)

    const saved = await mobileWeb.credentials.save('openai', 'sk-secret-mobile-987654321')
    expect(saved.ok).toBe(true)
    if (saved.ok) {
      expect(saved.summary.configured).toBe(true)
      expect(saved.summary.storage).toBe('session-only')
      expect(saved.summary.masked).toBe('sk-s••••4321')
    }

    const list = await mobileWeb.credentials.list()
    expect(list.openai?.configured).toBe(true)

    const allPersistedValues = [...store.entries()].map(([k, v]) => `${k}:${v}`).join('\n')
    expect(allPersistedValues).not.toContain('sk-secret-mobile-987654321')

    await mobileWeb.credentials.remove('openai')
    expect(await mobileWeb.credentials.list()).toEqual({})

    await mobileWeb.credentials.save('deepseek', 'sk-ds-123456789')
    await mobileWeb.credentials.clearAll()
    expect(await mobileWeb.credentials.list()).toEqual({})
  })

  it('delegates Electron adapter calls to the preload bridge', async () => {
    installMockLocalStorage()
    const getWorkspace = vi.fn().mockResolvedValue(null)
    const saveWorkspace = vi.fn().mockResolvedValue(true)
    const resetWorkspace = vi.fn().mockResolvedValue(true)
    const getSettings = vi.fn().mockResolvedValue({ version: 1 })
    const saveSettings = vi.fn().mockResolvedValue(true)
    const listCredentials = vi.fn().mockResolvedValue({})
    const saveCredential = vi.fn().mockResolvedValue({
      ok: true as const,
      summary: {
        configured: true,
        masked: 'sk-a••••1234',
        updatedAt: '2026-12-13T00:00:00.000Z',
        storage: 'safeStorage' as const,
      },
    })
    const deleteCredential = vi.fn().mockResolvedValue({ ok: true })
    const clearAllCredentials = vi.fn().mockResolvedValue({ ok: true })
    const openExternal = vi.fn().mockResolvedValue(true)
    const showDueReviewNotification = vi.fn().mockResolvedValue(true)
    const submitCapture = vi.fn().mockResolvedValue(true)
    const onCaptureSubmitted = vi.fn().mockReturnValue(() => {})
    const onNavigateReviewQueue = vi.fn().mockReturnValue(() => {})
    const closeCapture = vi.fn().mockResolvedValue(undefined)
    const getCaptureShortcut = vi.fn().mockResolvedValue('CommandOrControl+Shift+G')
    const updateCaptureShortcut = vi
      .fn()
      .mockResolvedValue({ ok: true, activeAccelerator: 'CommandOrControl+Shift+K' })
    const probeOllama = vi.fn().mockResolvedValue({ ok: true, models: ['qwen3:8b'], latencyMs: 12 })
    const probeProviderModels = vi.fn().mockResolvedValue({
      ok: true,
      models: ['gpt-6.2-sol', 'gpt-6-luna'],
      latencyMs: 240,
    })
    const loadTranslationCache = vi.fn().mockResolvedValue(null)
    const saveTranslationCache = vi.fn().mockResolvedValue(true)
    const clearTranslationCache = vi.fn().mockResolvedValue(true)
    const translateBatch = vi.fn().mockResolvedValue({
      ok: true as const,
      engineLabel: 'DeepL',
      items: [{ unitId: 'u1', translatedText: '测试译文' }],
    })
    const getDiagnosticsMeta = vi.fn().mockResolvedValue({
      appVersion: '0.1.0',
      electronVersion: '45.0.0',
      chromeVersion: '136.0.0',
      nodeVersion: '22.0.0',
      platform: 'win32',
      safeStorageAvailable: true,
      settingsFileReady: true,
    })

    const minimize = vi.fn().mockResolvedValue(undefined)
    const toggleMaximize = vi.fn().mockResolvedValue(true)
    const isMaximized = vi.fn().mockResolvedValue(false)
    const close = vi.fn().mockResolvedValue(undefined)
    const onMaximizedChange = vi.fn().mockReturnValue(() => {})
    const onFocusChange = vi.fn().mockReturnValue(() => {})
    const adapter = createElectronPlatformAdapter({
      platform: 'win32',
      openCapture: vi.fn().mockResolvedValue(undefined),
      closeCapture,
      minimize,
      toggleMaximize,
      isMaximized,
      close,
      onMaximizedChange,
      onFocusChange,
      openExternal,
      readClipboardImageDataUrl: vi.fn().mockResolvedValue(null),
      onCaptureFocus: vi.fn().mockReturnValue(() => {}),
      getSettings,
      saveSettings,
      getWorkspace,
      saveWorkspace,
      resetWorkspace,
      loadTranslationCache,
      saveTranslationCache,
      clearTranslationCache,
      translateBatch,
      showDueReviewNotification,
      submitCapture,
      onCaptureSubmitted,
      onNavigateReviewQueue,
      listCredentials,
      saveCredential,
      deleteCredential,
      clearAllCredentials,
      getCaptureShortcut,
      updateCaptureShortcut,
      probeOllama,
      probeProviderModels,
      getDiagnosticsMeta,
    })

    expect(adapter.runtime).toBe('electron')
    expect(adapter.storageBackend).toBe('electron-ipc')
    expect(adapter.capabilities.hasLiquidGlass).toBe(true)
    expect(adapter.desktop?.platform).toBe('win32')

    await adapter.desktop?.minimizeWindow()
    expect(await adapter.desktop?.toggleMaximizeWindow()).toBe(true)
    expect(await adapter.desktop?.isWindowMaximized()).toBe(false)
    await adapter.desktop?.closeWindow()
    adapter.desktop?.onWindowMaximizedChange(() => {})
    adapter.desktop?.onWindowFocusChange(() => {})

    await adapter.workspace.load()
    await adapter.settings.load()
    await adapter.credentials.save('openai', 'sk-abcd1234')
    await adapter.external.openUrl('https://example.com')
    await adapter.external.openUrl('javascript:alert(1)')
    await adapter.notifications.showDueReview({ title: 'T', body: 'B' })
    await adapter.desktop?.closeCapture()
    await adapter.desktop?.submitCapture({ rawInput: 'hello' })
    adapter.desktop?.onCaptureSubmitted(() => {})
    adapter.desktop?.onNavigateReviewQueue(() => {})
    await adapter.desktop?.probeOllama('http://127.0.0.1:11434')
    const probeRes = await adapter.desktop?.probeProviderModels?.({
      providerId: 'openai',
      kind: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
    })
    expect(probeRes?.ok).toBe(true)
    expect(probeRes?.models).toContain('gpt-6.2-sol')
    await adapter.desktop?.getDiagnosticsMeta()
    await adapter.translation.loadCache()
    await adapter.translation.translateBatch({
      engine: 'deepl',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossary: [],
      deeplTier: 'free',
      units: [{ unitId: 'u1', text: 'Hello', fieldKind: 'quote' }],
    })
    await adapter.translation.clearCache()

    expect(minimize).toHaveBeenCalledTimes(1)
    expect(toggleMaximize).toHaveBeenCalledTimes(1)
    expect(isMaximized).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(onMaximizedChange).toHaveBeenCalledTimes(1)
    expect(onFocusChange).toHaveBeenCalledTimes(1)
    expect(loadTranslationCache).toHaveBeenCalledTimes(1)
    expect(translateBatch).toHaveBeenCalledTimes(1)
    expect(clearTranslationCache).toHaveBeenCalledTimes(1)

    expect(getWorkspace).toHaveBeenCalledTimes(1)
    expect(getSettings).toHaveBeenCalledTimes(1)
    expect(saveCredential).toHaveBeenCalledWith('openai', 'sk-abcd1234')
    expect(openExternal).toHaveBeenCalledTimes(1)
    expect(openExternal).toHaveBeenCalledWith('https://example.com')
    expect(showDueReviewNotification).toHaveBeenCalledTimes(1)
    expect(closeCapture).toHaveBeenCalledTimes(1)
    expect(submitCapture).toHaveBeenCalledWith({ rawInput: 'hello' })
    expect(onCaptureSubmitted).toHaveBeenCalledTimes(1)
    expect(onNavigateReviewQueue).toHaveBeenCalledTimes(1)
    expect(probeOllama).toHaveBeenCalledWith('http://127.0.0.1:11434')
    expect(probeProviderModels).toHaveBeenCalledWith({
      providerId: 'openai',
      kind: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
    })
    expect(getDiagnosticsMeta).toHaveBeenCalledTimes(1)
  })

  it('surfaces Linux opener failures without leaking the URL or retrying externally', async () => {
    const openExternal = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(Error('private detail'))
    const linux = createElectronPlatformAdapter({ platform: 'linux', openExternal } as unknown as GlassNewsDesktopBridge)
    const url = 'https://example.com/?q=private'
    try {
      await linux.external.openUrl(url)
      expect(getToast()).toBeNull()
      for (let i = 0; i < 2; i++) {
        await linux.external.openUrl(url)
        expect(getToast()?.message).toContain('默认浏览器')
        expect(getToast()?.message).not.toContain('private')
        dismissToast()
      }
      await linux.external.openUrl('file:///etc/hosts')
      expect(openExternal).toHaveBeenCalledTimes(3)
      expect(getToast()).toBeNull()
    } finally {
      dismissToast()
    }
  })

  it('isolates translation cache keys and enforces browser security/CORS guardrails', async () => {
    const store = installMockLocalStorage()
    const desktopPreview = createBrowserPlatformAdapter({
      runtime: 'browser',
      storagePrefix: 'glassnews',
    })
    const mobileWeb = createBrowserPlatformAdapter({
      runtime: 'mobile-web',
      storagePrefix: 'glassnews.mobile',
    })

    await desktopPreview.translation.saveCache({
      version: 1,
      updatedAt: '2026-12-13T00:00:00.000Z',
      entries: {},
    })
    expect(store.has('glassnews.translations.v1')).toBe(true)
    expect(store.has('glassnews.mobile.translations.v1')).toBe(false)

    const deeplRes = await mobileWeb.translation.translateBatch({
      engine: 'deepl',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossary: [],
      deeplTier: 'free',
      units: [{ unitId: 'u1', text: 'Test English sentence', fieldKind: 'quote' }],
    })
    expect(deeplRes.ok).toBe(false)
    if (!deeplRes.ok) {
      expect(deeplRes.errorCode).toBe('cors_blocked')
    }

    const ollamaRes = await desktopPreview.translation.translateBatch({
      engine: 'byok-llm',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossary: [],
      deeplTier: 'free',
      provider: {
        id: 'ollama-local',
        name: '本地 Ollama',
        kind: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen3.5:9b',
      },
      units: [{ unitId: 'u1', text: 'Test English sentence', fieldKind: 'quote' }],
    })
    expect(ollamaRes.ok).toBe(false)
    if (!ollamaRes.ok) {
      expect(ollamaRes.errorCode).toBe('desktop_only')
    }
  })

  it('contains zero direct window.glassNewsDesktop references outside src/platform and src/env.d.ts', () => {
    const files = collectTsFiles(SRC_DIR).filter((file) => file !== ENV_FILE)
    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      if (content.includes('glassNewsDesktop')) {
        violations.push(relative(ROOT_DIR, file))
      }
    }
    expect(violations).toEqual([])
  })
})
