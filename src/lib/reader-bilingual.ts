import type { ReaderWebBilingualEngine } from '@/contracts/backend'

export function isReaderBilingualEngine(value: unknown): value is ReaderWebBilingualEngine {
  return value === 'free-direct' || value === 'byok-llm' || value === 'deepl'
}
