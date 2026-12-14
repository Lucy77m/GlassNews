/** Stop waiting for a request and ignore late responses while releasing the timer and listener. */
export function awaitRequest<T>(request: Promise<T>, signal?: AbortSignal, timeoutMs = 75_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const finish = (callback: () => void) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      callback()
    }
    const abort = () => finish(() => reject(new DOMException('已取消翻译', 'AbortError')))
    const timer = setTimeout(() => finish(() => reject(new Error('翻译请求超时，请重试'))), timeoutMs)
    request.then((value) => finish(() => resolve(value)), (error) => finish(() => reject(error)))
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  })
}
