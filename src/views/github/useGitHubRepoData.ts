import { useMemo, useState } from 'react'
import type { GitHubReadme, GitHubRelease, GitHubRepo, GitHubTrack } from '@/contracts/github'
import { useGitHubData } from './github-data'

/** Keep the tracked snapshot's dates/counts when public metadata has only a subset of fields. */
function mergeRepositoryMetadata(repo: GitHubRepo, fetched?: GitHubRepo | null, tracked?: GitHubRepo): GitHubRepo {
  return {
    ...(fetched ?? repo), ...tracked,
    forks: tracked?.forks ?? fetched?.forks ?? repo.forks,
    license: tracked?.license ?? fetched?.license ?? repo.license,
    updatedAt: tracked?.updatedAt ?? fetched?.updatedAt ?? repo.updatedAt,
  }
}

export function useGitHubRepoData(repo: GitHubRepo, track?: GitHubTrack) {
  const [revision, setRevision] = useState(0)
  const [releaseRevision, setReleaseRevision] = useState(0)
  const [releaseCacheRevision, setReleaseCacheRevision] = useState(0)
  const readmeRequest = useMemo(() => ({ op: 'readme' as const, repo }), [repo])
  // Releases depend on the repository name, not the refreshed Star metadata.
  const releasesRequest = useMemo(() => ({
    op: 'releases' as const, repo: { name: repo.name, stars: 0, description: '' },
  }), [repo.name])
  const metadataRequest = useMemo(() => repo.forks === undefined || !repo.license
    ? { op: 'metadata' as const, repo } : null, [repo])
  const { result: readme, pending } = useGitHubData<GitHubReadme>(readmeRequest, revision)
  const { result: releases, pending: releasesPending } = useGitHubData<GitHubRelease[]>(releasesRequest, releaseRevision, releaseCacheRevision)
  const { result: publicMetadata } = useGitHubData<GitHubRepo>(metadataRequest, 0)
  const metadata = mergeRepositoryMetadata(repo, publicMetadata?.data, track?.repo)
  return {
    readme, pending, releases, releasesPending, metadata,
    reloadReadme: () => setRevision((value) => value + 1),
    reloadReleases: () => setReleaseRevision((value) => value + 1),
    refreshReleaseCache: () => setReleaseCacheRevision((value) => value + 1),
  }
}
