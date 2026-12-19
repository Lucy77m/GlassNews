import { Capacitor, registerPlugin } from '@capacitor/core'
import type { BoundHttpPlugin } from './bound-http-bridge'

/**
 * Stage A4 — Native LAN transfer bridge.
 * Android implements exact certificate SHA-256 pinning (`LanPinningVerifier`) plus private-IPv4 /
 * no-redirect enforcement. Web preview has no native transport and reports `unavailable` honestly.
 */

export interface MobileLanNativeRequest {
  host: string
  port: number
  certFp: string
  method: 'GET' | 'POST'
  path: string
  body: string
  headers?: Record<string, string>
  /** Label only explicitly triggered transfer operations. */
  userInitiated?: boolean
}

export interface MobileLanNativeResponse {
  status: number
  body: string
}

export type LocalNetworkScope = 'pairing' | 'webdav' | 'other'
export type MobileLocalNetworkAccessErrorCode =
  | 'LOCAL_NETWORK_PERMISSION_DENIED'
  | 'LOCAL_NETWORK_MANUAL_ACTION_REQUIRED'
  | 'LOCAL_NETWORK_UNAVAILABLE'

export function localAccessMessageKey(code: string | undefined) {
  if (code === 'LOCAL_NETWORK_PERMISSION_DENIED') return 'mobile.a2.webdav.localPermissionDenied' as const
  if (code === 'LOCAL_NETWORK_MANUAL_ACTION_REQUIRED') return 'mobile.a2.webdav.localManualAction' as const
  if (code === 'LOCAL_NETWORK_UNAVAILABLE') return 'mobile.a2.webdav.localAccessUnknown' as const
  return null
}

export interface GlassNewsLanTransferPluginInterface {
  request(options: MobileLanNativeRequest): Promise<MobileLanNativeResponse>
  ensureLocalNetworkAccess?(options: {
    host: string
    scope: LocalNetworkScope
    userInitiated: boolean
  }): Promise<{ status: 'granted' | MobileLocalNetworkAccessErrorCode }>
}

export const GlassNewsLanTransfer = registerPlugin<GlassNewsLanTransferPluginInterface & BoundHttpPlugin>('GlassNewsLanTransfer')

export class MobileLocalNetworkAccessError extends Error {
  constructor(readonly code: MobileLocalNetworkAccessErrorCode) {
    super(code)
    this.name = 'MobileLocalNetworkAccessError'
  }
}

/** The permission bridge is consulted only for a validated private address, before any request. */
export async function requireMobileLocalNetworkAccess(
  host: string,
  scope: LocalNetworkScope,
  userInitiated: boolean,
  plugin: GlassNewsLanTransferPluginInterface = GlassNewsLanTransfer,
): Promise<void> {
  if (!plugin.ensureLocalNetworkAccess) {
    throw new MobileLocalNetworkAccessError('LOCAL_NETWORK_UNAVAILABLE')
  }
  let status: string | undefined
  try {
    status = (await plugin.ensureLocalNetworkAccess({ host, scope, userInitiated }))?.status
  } catch {
    throw new MobileLocalNetworkAccessError('LOCAL_NETWORK_UNAVAILABLE')
  }
  if (status === 'granted') return
  if (status === 'LOCAL_NETWORK_PERMISSION_DENIED' || status === 'LOCAL_NETWORK_MANUAL_ACTION_REQUIRED') {
    throw new MobileLocalNetworkAccessError(status)
  }
  throw new MobileLocalNetworkAccessError('LOCAL_NETWORK_UNAVAILABLE')
}

export type MobileLanTransferBackend = 'android-pinning' | 'unavailable'

export interface MobileLanTransferBridge {
  readonly backend: MobileLanTransferBackend
  request(options: MobileLanNativeRequest): Promise<MobileLanNativeResponse>
}

export interface CreateMobileLanTransferBridgeOptions {
  isNative?: boolean
  plugin?: GlassNewsLanTransferPluginInterface
}

export class MobileLanTransferUnavailableError extends Error {
  readonly code = 'LAN_NATIVE_UNAVAILABLE'
  constructor() {
    super('Pinned LAN transfer transport is unavailable in this environment')
    this.name = 'MobileLanTransferUnavailableError'
  }
}

export function createMobileLanTransferBridge(
  options: CreateMobileLanTransferBridgeOptions = {},
): MobileLanTransferBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative =
    native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsLanTransfer'))
  const plugin = options.plugin ?? GlassNewsLanTransfer

  if (!useNative) {
    return {
      backend: 'unavailable',
      async request(): Promise<MobileLanNativeResponse> {
        throw new MobileLanTransferUnavailableError()
      },
    }
  }

  return {
    backend: 'android-pinning',
    async request(request: MobileLanNativeRequest): Promise<MobileLanNativeResponse> {
      if (!options.plugin || typeof options.plugin.ensureLocalNetworkAccess === 'function') {
        await requireMobileLocalNetworkAccess(request.host, 'pairing', request.userInitiated === true, plugin)
      }
      const res = await plugin.request(request)
      return {
        status: Number.isFinite(res?.status) ? Number(res.status) : 0,
        body: typeof res?.body === 'string' ? res.body : '',
      }
    },
  }
}
