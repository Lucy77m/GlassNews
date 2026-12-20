import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllCredentialsVault, deleteCredential, getCredentialsPath, getDiagnosticsMeta, listCredentialSummaries, saveCredential,
} from '../electron/settings-service'
import { registerSettingsIpc } from '../electron/ipc/settings-ipc'
import type { MainIpcContext } from '../electron/ipc/types'
import { GitHubPatSettings } from '@/components/settings/sections/GitHubPatSettings'
import {
  createElectronPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type GlassNewsDesktopBridge,
} from '@/platform'
import { clearAllCredentials, removeProviderCredential, setProviderCredential } from '@/settings/store'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

// No real keyring, account, or network. Only the Electron transport and OS crypto are simulated.
const stub = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  root: '',
  available: true,
  encrypt: vi.fn((value: string) => Buffer.from(value)),
  decrypt: vi.fn((data: Buffer) => data.toString()),
}))
vi.mock('electron-updater', () => ({ default: { autoUpdater: null } }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (name: string, fn: (...args: unknown[]) => unknown) => stub.handlers.set(name, fn),
  },
  app: { getPath: () => stub.root, getVersion: () => '0.1.0' },
  safeStorage: {
    isEncryptionAvailable: () => stub.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: stub.encrypt,
    decryptString: stub.decrypt,
  },
}))

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'GlassNews-credential-test-'))
  stub.available = true
  const bridge = {
    github: {},
    listCredentials: async () => listCredentialSummaries(),
    saveCredential: async (id: string, key: string) => saveCredential(id, key),
    deleteCredential: async (id: string) => deleteCredential(id),
    clearAllCredentials: async () => clearAllCredentialsVault(),
  } as GlassNewsDesktopBridge
  setPlatformAdapter(createElectronPlatformAdapter(bridge))
})

afterEach(() => {
  resetPlatformAdapter()
  rmSync(stub.root, { recursive: true, force: true })
})

describe('desktop credential removal', () => {
  it('retains the masked PAT and existing vault until the keyring permits removal', async () => {
    fixtureSystemUiLocale('zh-CN')
    const render = () => renderToStaticMarkup(createElement(GitHubPatSettings))
    expect(await setProviderCredential('github-pat', 'fake-fixture-only')).toEqual({ ok: true })
    expect(await setProviderCredential('service', 'other-fixture')).toEqual({ ok: true })
    expect(render()).toContain('清除 PAT')
    expect(render()).not.toContain('fake-fixture-only')
    const original = readFileSync(getCredentialsPath())
    stub.available = false
    vi.clearAllMocks()
    expect(listCredentialSummaries()).toEqual({})
    await expect(removeProviderCredential('github-pat')).rejects.toThrow('系统钥匙串')
    expect(render()).toContain('清除 PAT')
    expect(readFileSync(getCredentialsPath())).toEqual(original)
    expect(stub.encrypt).not.toHaveBeenCalled()
    expect(stub.decrypt).not.toHaveBeenCalled()

    stub.available = true
    stub.encrypt.mockImplementationOnce(() => { throw Error('simulated encryption failure') })
    await expect(removeProviderCredential('github-pat')).rejects.toThrow()
    expect(render()).toContain('清除 PAT')
    expect(readFileSync(getCredentialsPath())).toEqual(original)
    await removeProviderCredential('github-pat')
    expect(render()).not.toContain('清除 PAT')
    expect(Object.keys(listCredentialSummaries())).toEqual(['service'])
    await clearAllCredentials()
    expect(existsSync(getCredentialsPath())).toBe(false)
    await clearAllCredentials()
  })

  it('allows an explicit full reset of an unreadable file without keyring access or decryption', async () => {
    writeFileSync(getCredentialsPath(), 'unreadable-fixture')
    stub.available = false
    vi.clearAllMocks()
    expect(getDiagnosticsMeta().credentialVaultPresent).toBe(true)
    await clearAllCredentials()
    expect(getDiagnosticsMeta().credentialVaultPresent).toBe(false)
    expect(existsSync(getCredentialsPath())).toBe(false)
    expect(stub.decrypt).not.toHaveBeenCalled()
    expect(stub.encrypt).not.toHaveBeenCalled()
  })

  it('only lets the main settings renderer request a complete reset', () => {
    const webContents = { mainFrame: {} }
    const mainWindow = { webContents, isDestroyed: () => false }
    registerSettingsIpc({ mainWindow } as unknown as MainIpcContext)
    const clear = stub.handlers.get('credentials:clear')!
    writeFileSync(getCredentialsPath(), 'unreadable-fixture')
    expect(clear({ sender: {}, senderFrame: webContents.mainFrame })).toEqual({ ok: false })
    expect(clear({ sender: webContents, senderFrame: {} })).toEqual({ ok: false })
    expect(existsSync(getCredentialsPath())).toBe(true)
    expect(clear({ sender: webContents, senderFrame: webContents.mainFrame })).toEqual({ ok: true })
    expect(existsSync(getCredentialsPath())).toBe(false)
  })

  it('reports a full-clear failure instead of treating a directory as a vault', async () => {
    fixtureSystemUiLocale('zh-CN', { initializeRuntime: true })
    mkdirSync(getCredentialsPath())
    expect(getDiagnosticsMeta().credentialVaultPresent).toBe(false)
    await expect(clearAllCredentials()).rejects.toThrow('密钥文件')
    expect(existsSync(getCredentialsPath())).toBe(true)
  })

  it.runIf(process.platform === 'linux')('neither follows nor unlinks a redirected vault', async () => {
    fixtureSystemUiLocale('zh-CN', { initializeRuntime: true })
    const original = join(stub.root, 'other-file')
    writeFileSync(original, 'unrelated-fixture')
    symlinkSync(original, getCredentialsPath())
    expect(getDiagnosticsMeta().credentialVaultPresent).toBe(false)
    await expect(clearAllCredentials()).rejects.toThrow('密钥文件')
    expect(existsSync(getCredentialsPath())).toBe(true)
    expect(readFileSync(original, 'utf8')).toBe('unrelated-fixture')
  })
})
