import { createContext } from 'react'

export interface ArticleImageRetryScope {
  register(retry: () => void): () => void
  getFailedCount(): number
  subscribe(listener: () => void): () => void
  retryFailures(): void
}

/** One renderer-only registry per active article. It never stores URLs or image bytes. */
export function createArticleImageRetryScope(): ArticleImageRetryScope {
  const failures = new Set<() => void>()
  const subscribers = new Set<() => void>()
  const emit = () => subscribers.forEach((listener) => listener())
  return {
    register(retry) {
      failures.add(retry)
      emit()
      return () => { if (failures.delete(retry)) emit() }
    },
    getFailedCount: () => failures.size,
    subscribe(listener) {
      subscribers.add(listener)
      return () => { subscribers.delete(listener) }
    },
    retryFailures() {
      if (!failures.size) return
      const failed = [...failures]
      failures.clear()
      emit()
      failed.forEach((retry) => retry())
    },
  }
}

export const ArticleImageRetryContext = createContext<ArticleImageRetryScope | undefined>(undefined)
