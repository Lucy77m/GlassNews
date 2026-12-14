import { useEffect, useRef, useState } from 'react'
import type { GitHubRequest, GitHubResponse, GitHubResult } from '@/contracts/github'
import { getPlatformAdapter } from '@/platform'

export async function githubRequest<T extends GitHubResponse>(request: GitHubRequest): Promise<T> {
  const invoke = getPlatformAdapter().desktop?.github
  if (!invoke) throw new Error('GitHub 开源仅在桌面端提供')
  return await invoke(request) as T
}

type ReadRequest = Extract<GitHubRequest, { cacheOnly?: boolean }>
type ReadData = NonNullable<Extract<GitHubResponse, { state: string }>['data']>

export function useGitHubData<T extends ReadData>(request: ReadRequest | null, revision: number) {
  const lastRequest = useRef<{ request: ReadRequest; revision: number }>(null)
  const [current, setCurrent] = useState<{
    request: ReadRequest
    revision: number
    result: GitHubResult<T>
    pending: boolean
  }>()
  useEffect(() => {
    if (!request) return
    const force = lastRequest.current?.request === request && revision > lastRequest.current.revision
    lastRequest.current = { request, revision }
    let active = true
    const publish = (result: GitHubResult<T>, pending: boolean) => {
      if (active) setCurrent({ request, revision, result, pending })
    }
    if (!force) {
      void githubRequest({ ...request, cacheOnly: true }).then((cached) => {
        if (cached && 'data' in cached && cached.data !== null) {
          setCurrent((previous) => {
            if (!active || (previous?.request === request && previous.revision === revision && !previous.pending)) return previous
            return { request, revision, result: cached as GitHubResult<T>, pending: true }
          })
        }
      }).catch(() => {})
    }
    void githubRequest({ ...request, force }).then((result) => {
      publish(result as GitHubResult<T>, false)
    }).catch((error: unknown) => {
      publish({ data: null, state: 'error', message: error instanceof Error ? error.message : 'GitHub 请求失败' }, false)
    })
    return () => { active = false }
  }, [request, revision])

  return {
    result: request && request === current?.request ? current.result : undefined,
    pending: Boolean(request && (current?.request !== request || current.revision !== revision || current.pending)),
  }
}
