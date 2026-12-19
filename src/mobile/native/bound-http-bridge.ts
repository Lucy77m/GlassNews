import type { HttpOptions, HttpResponse } from '@capacitor/core'
import { GlassNewsLanTransfer } from './lan-transfer-bridge'

export interface BoundHttpPolicy {
  scope: 'public' | 'webdav' | 'other'
  allowLan: boolean
  userInitiated: boolean
  maxBytes: number
}

export type BoundMobileHttpRequester = (
  options: HttpOptions,
  policy: BoundHttpPolicy,
  signal?: AbortSignal,
) => Promise<HttpResponse>

export interface BoundHttpPlugin {
  requestBound(options: HttpOptions & BoundHttpPolicy & { requestId: string }): Promise<HttpResponse>
  cancelBound(options: { requestId: string }): Promise<void>
}

let nextRequestId = 0

export const requestBoundMobileHttp: BoundMobileHttpRequester = async (options, policy, signal) => {
  if (signal?.aborted) throw new Error('Request aborted')
  const requestId = `${Date.now().toString(36)}-${(nextRequestId++).toString(36)}`
  const timeoutMs = Math.min(45_000, options.readTimeout ?? 12_000)

  return new Promise<HttpResponse>((resolve, reject) => {
    let settled = false
    const finish = (callback: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      callback()
    }
    const cancel = (reason: string) => finish(() => {
      void GlassNewsLanTransfer.cancelBound({ requestId }).catch(() => {})
      reject(new Error(reason))
    })
    const onAbort = () => cancel('Request aborted')
    const timer = setTimeout(() => cancel('Request timed out'), timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })

    GlassNewsLanTransfer.requestBound({ ...options, ...policy, requestId }).then(
      (response) => finish(() => resolve(response)),
      (error) => finish(() => reject(error)),
    )
  })
}
