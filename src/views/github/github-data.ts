import { useEffect, useRef, useState } from 'react'
import type { GitHubRequest, GitHubResponse, GitHubResult } from '@/contracts/github'
import { getPlatformAdapter } from '@/platform'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

export async function githubRequest<T extends GitHubResponse>(request: GitHubRequest): Promise<T> {
  const invoke = getPlatformAdapter().desktop?.github
  if (!invoke) throw new Error(tr('github.githubOpenSourceIsOnly'))
  return await invoke(request) as T
}

type ReadRequest = Extract<GitHubRequest, { cacheOnly?: boolean }>
type ReadData = NonNullable<Extract<GitHubResponse, { state: string }>['data']>

export function useGitHubData<T extends ReadData>(request: ReadRequest | null, revision: number, cacheRevision = 0) {
  const { t } = useI18n()
  
  const lastRequest = useRef<{ request: ReadRequest; revision: number; cacheRevision: number }>(null)
  const [current, setCurrent] = useState<{
    request: ReadRequest
    revision: number
    cacheRevision: number
    result: GitHubResult<T>
    pending: boolean
  }>()
  useEffect(() => {
    if (!request) return
    const previous = lastRequest.current
    const force = previous?.request === request && revision > previous.revision
    // Refreshing a track already fetched and saved the release list.
    const cacheOnly = previous?.request === request && revision === previous.revision &&
      cacheRevision !== previous.cacheRevision
    lastRequest.current = { request, revision, cacheRevision }
    let active = true
    const publish = (result: GitHubResult<T>, pending: boolean) => {
      if (active) setCurrent({ request, revision, cacheRevision, result, pending })
    }
    if (!force && !cacheOnly) {
      void githubRequest({ ...request, cacheOnly: true }).then((cached) => {
        if (cached && 'data' in cached && cached.data !== null) {
          setCurrent((previous) => {
            if (!active || (previous?.request === request && previous.revision === revision && previous.cacheRevision === cacheRevision && !previous.pending)) return previous
            return { request, revision, cacheRevision, result: cached as GitHubResult<T>, pending: true }
          })
        }
      }).catch(() => {})
    }
    void githubRequest({ ...request, force, ...(cacheOnly ? { cacheOnly: true } : {}) }).then((result) => {
      publish(result as GitHubResult<T>, false)
    }).catch((error: unknown) => {
      publish({ data: null, state: 'error', message: error instanceof Error ? error.message : t('github.githubRequestFailed') }, false)
    })
    return () => { active = false }
  }, [request, revision, cacheRevision, t])

  return {
    result: request && request === current?.request ? current.result : undefined,
    pending: Boolean(request && (current?.request !== request || current.revision !== revision || current.cacheRevision !== cacheRevision || current.pending)),
  }
}
