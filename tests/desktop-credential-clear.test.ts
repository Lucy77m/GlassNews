import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllCredentialsVault, deleteCredential, getCredentialsPath, listCredentialSummaries, saveCredential,
} from '../electron/settings-service'
import { GitHubPatSettings } from '@/components/settings/sections/GitHubPatSettings'
import {
  createElectronPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type GlassNewsDesktopBridge,
} from '@/platform'
import { clearAllCredentials, removeProviderCredential, setProviderCredential } from '@/settings/store'

// No real keyring, account, or network. Only the Electron transport and OS crypto are simulated.
const stub = vi.hoisted(() => ({
  root: '',
  available: true,
  encrypt: vi.fn((value: string) => Buffer.from(value)),
  decrypt: vi.fn((data: Buffer) => data.toString()),
}))
vi.mock('electron', () => ({
  app: { getPath: () => stub.root },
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
    await expect(clearAllCredentials()).rejects.toThrow('系统钥匙串')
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

  it('leaves an unreadable vault intact on a full clear even when encryption is available', async () => {
    writeFileSync(getCredentialsPath(), 'unreadable-fixture')
    await expect(clearAllCredentials()).rejects.toThrow()
    expect(readFileSync(getCredentialsPath(), 'utf8')).toBe('unreadable-fixture')
  })
})
