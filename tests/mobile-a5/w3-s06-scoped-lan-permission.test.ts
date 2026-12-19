import { describe, expect, it, vi } from 'vitest'
import { createMobileLanTransferBridge, MobileLocalNetworkAccessError } from '@/mobile/native/lan-transfer-bridge'
import { createSelfHostedMobileFetch } from '@/mobile/native/http-bridge'

const FIXTURE_HOST = '192.168.50.20'
const FIXTURE_CONFIG = `https://${FIXTURE_HOST}:8443/dav`
const FIXTURE_SYNC = {
  host: FIXTURE_HOST, port: 8443, certFp: 'a'.repeat(64),
  method: 'GET' as const, path: '/v1/sync', body: '',
}

describe('A5 Android 17 scoped local-network permission adapter', () => {
  it('does not send a LAN-transfer request after the user declines access', async () => {
    const verify = vi.fn(async () => ({ status: 'LOCAL_NETWORK_PERMISSION_DENIED' as const }))
    const request = vi.fn(async () => ({ status: 200, body: '{}' }))
    const bridge = createMobileLanTransferBridge({
      isNative: true, plugin: { ensureLocalNetworkAccess: verify, request },
    })

    await expect(bridge.request({ ...FIXTURE_SYNC, userInitiated: true })).rejects.toMatchObject({
      code: 'LOCAL_NETWORK_PERMISSION_DENIED',
    })
    expect(verify).toHaveBeenCalledWith({ host: FIXTURE_HOST, scope: 'pairing', userInitiated: true })
    expect(request).not.toHaveBeenCalled()
  })

  it('passed authorization is scoped to an explicitly invoked transfer', async () => {
    const verify = vi.fn(async () => ({ status: 'granted' as const }))
    const request = vi.fn(async () => ({ status: 200, body: '{}' }))
    const bridge = createMobileLanTransferBridge({
      isNative: true, plugin: { ensureLocalNetworkAccess: verify, request },
    })
    await expect(bridge.request({ ...FIXTURE_SYNC, userInitiated: true })).resolves.toMatchObject({ status: 200 })
    expect(verify).toHaveBeenCalledWith({ host: FIXTURE_HOST, scope: 'pairing', userInitiated: true })
    expect(request).toHaveBeenCalledOnce()
  })

  it('does not turn an automatic private WebDAV attempt into a permission prompt or request', async () => {
    const nativeRequest = vi.fn(async () => ({ data: '{}', status: 200, headers: {}, url: FIXTURE_CONFIG }))
    const localNetworkAccess = vi.fn(async () => {
      throw new MobileLocalNetworkAccessError('LOCAL_NETWORK_MANUAL_ACTION_REQUIRED')
    })
    const transport = createSelfHostedMobileFetch({
      isNative: true, allowLanSelfHosted: true, nativeRequest, localNetworkAccess,
    })
    await expect(transport(FIXTURE_CONFIG)).rejects.toMatchObject({
      code: 'LOCAL_NETWORK_MANUAL_ACTION_REQUIRED',
    })
    expect(localNetworkAccess).toHaveBeenCalledWith(FIXTURE_HOST, 'webdav', false)
    expect(nativeRequest).not.toHaveBeenCalled()
  })

  it('does not consult the private permission gate for public WebDAV', async () => {
    const address = 'https://dav.example.com/dav'
    const nativeRequest = vi.fn(async () => ({ data: '{}', status: 200, headers: {}, url: address }))
    const localNetworkAccess = vi.fn(async () => {})
    const transport = createSelfHostedMobileFetch({
      isNative: true, allowLanSelfHosted: true, userInitiatedLocalNetwork: true, nativeRequest, localNetworkAccess,
    })
    await expect(transport(address)).resolves.toMatchObject({ status: 200 })
    expect(localNetworkAccess).not.toHaveBeenCalled()
    expect(nativeRequest).toHaveBeenCalledOnce()
  })
})
