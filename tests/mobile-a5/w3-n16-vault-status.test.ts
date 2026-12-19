import { describe, expect, it, vi } from 'vitest'
import { createMobileVault } from '@/mobile/native/vault-bridge'

describe('A5 native vault protection reporting', () => {
  it('does not call a native Keystore hardware-backed merely because the plugin exists', () => {
    const plugin = { getSecret: vi.fn(), setSecret: vi.fn(), deleteSecret: vi.fn(), hasSecret: vi.fn() }
    const vault = createMobileVault({ isNative: true, plugin })
    expect(vault.backend).toBe('android-keystore')
    expect(vault.isHardwareBacked).not.toBe(true)
  })

  it('uses only returned security-level metadata; unreported or unavailable is unknown', async () => {
    const plugin = { getSecret: vi.fn(), setSecret: vi.fn(), deleteSecret: vi.fn(), hasSecret: vi.fn(),
      readProtection: vi.fn().mockResolvedValueOnce({ level: 'hardware' }).mockResolvedValueOnce({ level: 'software' })
        .mockRejectedValueOnce(new Error('not provisioned')) }
    const vault = createMobileVault({ isNative: true, plugin })
    await expect(vault.readProtection?.()).resolves.toBe('hardware')
    await expect(vault.readProtection?.()).resolves.toBe('software')
    await expect(vault.readProtection?.()).resolves.toBe('unknown')
    expect(plugin.getSecret).not.toHaveBeenCalled()
    expect(plugin.setSecret).not.toHaveBeenCalled()
  })
})
