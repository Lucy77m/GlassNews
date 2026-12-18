import { Capacitor, registerPlugin } from '@capacitor/core'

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
}

export interface MobileLanNativeResponse {
  status: number
  body: string
}

export interface GlassNewsLanTransferPluginInterface {
  request(options: MobileLanNativeRequest): Promise<MobileLanNativeResponse>
}

const GlassNewsLanTransfer = registerPlugin<GlassNewsLanTransferPluginInterface>('GlassNewsLanTransfer')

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
      const res = await plugin.request(request)
      return {
        status: Number.isFinite(res?.status) ? Number(res.status) : 0,
        body: typeof res?.body === 'string' ? res.body : '',
      }
    },
  }
}
