/** Limits decoded HTTP stream bytes without depending on Node or an arrayBuffer fallback. */
export class ResponseByteBudgetError extends Error {
  constructor(readonly limitBytes: number) {
    super('响应体超过 ' + limitBytes + ' 字节上限')
    this.name = 'ResponseByteBudgetError'
  }
}

export function capResponseByteBudget(ceiling: number, requested?: number): number {
  return typeof requested === 'number' && Number.isFinite(requested) && requested > 0
    ? Math.max(1, Math.min(ceiling, Math.floor(requested)))
    : ceiling
}

export function assertTextWithinResponseBudget(text: string, maxBytes: number): void {
  // If even the UTF-16 code-unit count is excessive, avoid allocating an encoded copy.
  if (text.length > maxBytes || new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new ResponseByteBudgetError(maxBytes)
  }
}

export async function readResponseBytesWithinBudget(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('Invalid response byte limit')
  const stream = response.body
  if (signal?.aborted) {
    void stream?.cancel(signal.reason).catch(() => undefined)
    signal.throwIfAborted()
  }
  const length = response.headers.get('content-length')?.trim()
  if (length && /^\d+$/.test(length) && Number(length) > maxBytes) {
    // Do not wait for underlying I/O to acknowledge a cancellation.
    void stream?.cancel().catch(() => undefined)
    throw new ResponseByteBudgetError(maxBytes)
  }
  if (!stream) return new Uint8Array(0)

  const reader = stream.getReader()
  const cancel = () => { void reader.cancel(signal?.reason).catch(() => undefined) }
  signal?.addEventListener('abort', cancel, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      signal?.throwIfAborted()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        cancel()
        throw new ResponseByteBudgetError(maxBytes)
      }
      chunks.push(value)
    }
  } finally {
    signal?.removeEventListener('abort', cancel)
    reader.releaseLock()
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export async function readResponseTextWithinBudget(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  return new TextDecoder().decode(await readResponseBytesWithinBudget(response, maxBytes, signal))
}
