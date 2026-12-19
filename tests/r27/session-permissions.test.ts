import { describe, expect, it, vi } from 'vitest'
import type { Session } from 'electron'

vi.mock('electron', () => ({
  app: { getLocale: () => 'zh-CN' },
}))

import {
  ALLOWED_SESSION_PERMISSIONS,
  installSessionPermissionPolicy,
  isSessionPermissionAllowed,
  type SessionDownloadBlockedInfo,
} from '../../electron/session-permissions'
import { translateMain } from '../../electron/i18n-main'

type RequestHandler = (
  webContents: unknown,
  permission: string,
  callback: (granted: boolean) => void,
  details?: unknown,
) => void
type CheckHandler = (webContents: unknown, permission: string, requestingOrigin?: string) => boolean
type DeviceHandler = (details: unknown) => boolean
type DownloadListener = (
  event: { preventDefault: () => void },
  item: { getURL: () => string; getFilename: () => string },
  webContents?: unknown,
) => void

class FakeSession {
  requestHandler: RequestHandler | null = null
  checkHandler: CheckHandler | null = null
  deviceHandler: DeviceHandler | null = null
  downloadListeners: DownloadListener[] = []

  setPermissionRequestHandler(handler: RequestHandler): void {
    this.requestHandler = handler
  }

  setPermissionCheckHandler(handler: CheckHandler): void {
    this.checkHandler = handler
  }

  setDevicePermissionHandler(handler: DeviceHandler): void {
    this.deviceHandler = handler
  }

  on(event: string, listener: DownloadListener): void {
    if (event === 'will-download') this.downloadListeners.push(listener)
  }
}

function fakeSession(): FakeSession {
  return new FakeSession()
}

function asSession(session: FakeSession): Session {
  return session as unknown as Session
}

describe('R27 S-01 · session permission policy', () => {
  it('allowlists only fullscreen and clipboard-sanitized-write', () => {
    expect([...ALLOWED_SESSION_PERMISSIONS].sort()).toEqual(['clipboard-sanitized-write', 'fullscreen'])
    expect(isSessionPermissionAllowed('fullscreen')).toBe(true)
    expect(isSessionPermissionAllowed('clipboard-sanitized-write')).toBe(true)
    for (const denied of [
      'media',
      'geolocation',
      'notifications',
      'clipboard-read',
      'midi',
      'midiSysex',
      'hid',
      'usb',
      'serial',
      'pointerLock',
      'openExternal',
      'display-capture',
      'window-management',
      'unknown',
      '',
      null,
      undefined,
    ]) {
      expect(isSessionPermissionAllowed(denied), String(denied)).toBe(false)
    }
  })

  it('denies every non-allowlisted permission through request, check and device handlers', () => {
    const session = fakeSession()
    const logger = { warn: vi.fn() }
    installSessionPermissionPolicy(asSession(session), { sessionName: 'default', logger })
    expect(session.requestHandler).toBeTypeOf('function')
    expect(session.checkHandler).toBeTypeOf('function')
    expect(session.deviceHandler).toBeTypeOf('function')

    const allowedRequest = ['fullscreen', 'clipboard-sanitized-write']
    const deniedRequest = [
      'media',
      'geolocation',
      'notifications',
      'clipboard-read',
      'midi',
      'midiSysex',
      'hid',
      'usb',
      'serial',
      'pointerLock',
      'openExternal',
      'display-capture',
    ]
    for (const permission of [...allowedRequest, ...deniedRequest]) {
      let granted: boolean | null = null
      session.requestHandler!({}, permission, (value) => { granted = value }, { requestingUrl: 'https://example.org/page' })
      expect(granted, `request:${permission}`).toBe(allowedRequest.includes(permission))
      expect(session.checkHandler!({}, permission, 'https://example.org'), `check:${permission}`)
        .toBe(allowedRequest.includes(permission))
    }

    for (const details of [{}, { deviceType: 'usb' }, { deviceType: 'serial' }, { deviceType: 'hid' }]) {
      expect(session.deviceHandler!(details)).toBe(false)
    }
    expect(logger.warn).toHaveBeenCalled()
  })

  it('cancels downloads by default and emits a localizable blocked notice', () => {
    const session = fakeSession()
    const logger = { warn: vi.fn() }
    const blocked: SessionDownloadBlockedInfo[] = []
    installSessionPermissionPolicy(asSession(session), {
      sessionName: 'persist:reader-web',
      logger,
      onDownloadBlocked: (info) => blocked.push(info),
    })
    expect(session.downloadListeners).toHaveLength(1)

    const preventDefault = vi.fn()
    session.downloadListeners[0]!(
      { preventDefault },
      { getURL: () => 'https://example.org/file.zip?token=secret', getFilename: () => 'file.zip' },
    )
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(blocked).toEqual([
      {
        sessionName: 'persist:reader-web',
        url: 'https://example.org/file.zip?token=secret',
        filename: 'file.zip',
      },
    ])
    expect(logger.warn).toHaveBeenCalledWith(
      'Download blocked by session policy',
      expect.objectContaining({
        sessionName: 'persist:reader-web',
        origin: 'https://example.org',
        filename: 'file.zip',
      }),
    )
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('token=secret')
  })

  it('never lets a broken notice callback or missing logger restore a download', () => {
    const session = fakeSession()
    installSessionPermissionPolicy(asSession(session), {
      sessionName: 'capture',
      onDownloadBlocked: () => {
        throw new Error('toast failed')
      },
    })
    const preventDefault = vi.fn()
    expect(() =>
      session.downloadListeners[0]!(
        { preventDefault },
        { getURL: () => 'blob:https://example.org/1', getFilename: () => 'a.bin' },
      ),
    ).not.toThrow()
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })

  it('installs only once per session so will-download listeners do not accumulate', () => {
    const session = fakeSession()
    installSessionPermissionPolicy(asSession(session), { sessionName: 'first' })
    const firstRequestHandler = session.requestHandler
    installSessionPermissionPolicy(asSession(session), { sessionName: 'second' })
    expect(session.downloadListeners).toHaveLength(1)
    expect(session.requestHandler).toBe(firstRequestHandler)
  })

  it('ships four-locale blocked-download prompt copy', () => {
    for (const locale of ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const) {
      const title = translateMain(locale, 'notify.downloadBlockedTitle')
      const body = translateMain(locale, 'notify.downloadBlockedBody')
      expect(title).not.toBe('notify.downloadBlockedTitle')
      expect(body).not.toBe('notify.downloadBlockedBody')
      expect(title.length).toBeGreaterThan(0)
      expect(body.length).toBeGreaterThan(0)
    }
    expect(translateMain('en-US', 'notify.downloadBlockedTitle')).not.toBe(translateMain('zh-CN', 'notify.downloadBlockedTitle'))
    expect(translateMain('ja-JP', 'notify.downloadBlockedBody')).not.toBe(translateMain('zh-CN', 'notify.downloadBlockedBody'))
    expect(translateMain('ko-KR', 'notify.downloadBlockedBody')).not.toBe(translateMain('zh-CN', 'notify.downloadBlockedBody'))
  })
})
