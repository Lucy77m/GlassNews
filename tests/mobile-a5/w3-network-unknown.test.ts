import { Capacitor } from '@capacitor/core'
import { Network } from '@capacitor/network'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shouldAutoRefreshOnLaunch } from '@/mobile/engine/sync-service'
import { shouldRunAutoWebdavSync } from '@/mobile/engine/webdav-sync-service'
import { getMobileNetworkStatus, subscribeMobileNetwork } from '@/mobile/native/device-bridge'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { MobileReaderBlocks } from '@/mobile/views/MobileReaderBlocks'

vi.mock('@capacitor/network', () => ({ Network: { getStatus: vi.fn() } }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('A5 S07: unknown network never counts as Wi-Fi', () => {
  it('keeps Wi-Fi-only automatic actions closed when the native query fails', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    vi.mocked(Network.getStatus).mockRejectedValueOnce(new Error('Synthetic unavailable network plugin'))
    vi.stubGlobal('navigator', { onLine: true })
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({
      wifiAutoRefreshOnLaunch: true,
      webdavEnabled: true,
      webdavAutoSync: true,
      webdavAutoSyncWifiOnly: true,
      webdavUrl: 'https://dav.example.test/library',
    })
    const networkInfo = await getMobileNetworkStatus()
    expect(networkInfo).toEqual({ connected: true, connectionType: 'unknown', isWifi: false, isCellular: false })
    expect(await shouldAutoRefreshOnLaunch(repo, { networkInfo })).toMatchObject({ shouldRefresh: false })
    expect(await shouldRunAutoWebdavSync(repo, { networkInfo })).toMatchObject({ shouldSync: false })

    vi.mocked(Network.getStatus).mockResolvedValueOnce({ connected: true, connectionType: 'wifi' })
    const wifi = await getMobileNetworkStatus()
    expect(await shouldAutoRefreshOnLaunch(repo, { networkInfo: wifi })).toMatchObject({ shouldRefresh: true })
    expect(await shouldRunAutoWebdavSync(repo, { networkInfo: wifi })).toMatchObject({ shouldSync: true })

    vi.mocked(Network.getStatus).mockResolvedValueOnce({ connected: true, connectionType: 'cellular' })
    const cellular = await getMobileNetworkStatus()
    expect(cellular).toMatchObject({ isWifi: false, isCellular: true })
    expect(await shouldAutoRefreshOnLaunch(repo, { networkInfo: cellular })).toMatchObject({ shouldRefresh: false })
    expect(await shouldRunAutoWebdavSync(repo, { networkInfo: cellular })).toMatchObject({ shouldSync: false })
  })

  it('does not turn a browser online event into a claimed Wi-Fi connection', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    vi.stubGlobal('navigator', { onLine: true })
    const eventTarget = new EventTarget()
    vi.stubGlobal('window', eventTarget)
    const listener = vi.fn()
    const unsubscribe = subscribeMobileNetwork(listener)
    eventTarget.dispatchEvent(new Event('online'))
    expect(listener).toHaveBeenLastCalledWith({ connected: true, connectionType: 'unknown', isWifi: false, isCellular: false })
    expect(await getMobileNetworkStatus()).toMatchObject({ connected: true, isWifi: false })
    eventTarget.dispatchEvent(new Event('offline'))
    expect(listener).toHaveBeenLastCalledWith({ connected: false, connectionType: 'none', isWifi: false, isCellular: false })
    unsubscribe()
  })

  it('renders only the explicit image-load control until Wi-Fi is confirmed', () => {
    const url = 'https://images.example.test/fixture.png'
    const props = {
      blocks: [{ type: 'image' as const, originalUrl: url, proxyUrl: url, alt: 'Fixture diagram' }],
      mode: 'original' as const,
      translations: {},
      wifiOnlyImages: true,
      t: (key: string) => key,
    }
    const untilConfirmed = renderToStaticMarkup(createElement(MobileReaderBlocks, props))
    expect(untilConfirmed).toContain('reader-cellular-image-placeholder')
    expect(untilConfirmed).not.toContain('<img')
    const confirmed = renderToStaticMarkup(createElement(MobileReaderBlocks, { ...props, isWifi: true }))
    expect(confirmed).not.toContain('reader-cellular-image-placeholder')
    expect(confirmed).toContain('<img')
  })
})
