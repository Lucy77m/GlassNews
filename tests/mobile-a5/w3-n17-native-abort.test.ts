import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const doubles = vi.hoisted(() => ({
  requestBound: vi.fn(), cancelBound: vi.fn(), legacyRequest: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true },
  CapacitorHttp: { request: doubles.legacyRequest },
  registerPlugin: () => ({ requestBound: doubles.requestBound, cancelBound: doubles.cancelBound }),
}))
import { createMobileFetch } from '@/mobile/native/http-bridge'
const url = 'https://news.example.com/feed'
beforeEach(() => {
  vi.resetAllMocks()
  doubles.requestBound.mockImplementation(() => new Promise(() => {}))
  doubles.legacyRequest.mockImplementation(() => new Promise(() => {}))
  doubles.cancelBound.mockResolvedValue(undefined)
})
afterEach(() => vi.useRealTimers())
describe('abort propagates from the existing public fetch to a native operation', () => {
  it('cancels the specific registered native request on caller abort', async () => {
    const control = new AbortController()
    const result = createMobileFetch({ isNative:true })(url, { signal: control.signal })
    const rejected = expect(result).rejects.toThrow(/aborted/i)
    control.abort()
    await rejected
    expect(doubles.requestBound).toHaveBeenCalledTimes(1)
    const id = doubles.requestBound.mock.calls[0]?.[0]?.requestId
    expect(typeof id).toBe('string')
    expect(doubles.cancelBound).toHaveBeenCalledWith({ requestId:id })
    expect(doubles.legacyRequest).not.toHaveBeenCalled()
  })
  it('sends the same native cancellation on deadline but not after a completed response', async () => {
    vi.useFakeTimers()
    const read = createMobileFetch({ isNative: true, timeoutMs: 50 })
    const timed = expect(read(url)).rejects.toThrow(/timed out/i)
    await vi.advanceTimersByTimeAsync(60); await timed
    expect(doubles.cancelBound).toHaveBeenCalledTimes(1)
    doubles.requestBound.mockResolvedValueOnce({ url, status:200, data:'ok', headers:{} })
    expect(await (await read(url)).text()).toBe('ok')
    await vi.advanceTimersByTimeAsync(60)
    expect(doubles.cancelBound).toHaveBeenCalledTimes(1)
  })
})
