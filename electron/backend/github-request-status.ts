import type { GitHubNotice, GitHubProblem } from '../../src/contracts/github'
import { classifyNetError, NetHttpError } from './net-client'

export class GitHubRequestFailure extends Error {
  constructor(readonly problem: GitHubProblem, readonly notice?: GitHubNotice) {
    super(problem)
  }
}

const offlineCode = /\b(?:ERR_INTERNET_DISCONNECTED|ENETDOWN)\b/
const connectionCode = /\b(?:EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ERR_NAME_NOT_RESOLVED|ERR_PROXY_CONNECTION_FAILED|ERR_CONNECTION_[A-Z_]+|ERR_TIMED_OUT)\b/

function knownTransportCode(error: Error, pattern: RegExp): boolean {
  const cause = error.cause
  const causeCode = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined
  return pattern.test(error.message) || (typeof causeCode === 'string' && pattern.test(causeCode))
}

/** Return only actionable, bounded codes, never upstream bodies/URLs or proxy details. */
export function githubRequestProblem(error: unknown, searchApi = false): GitHubProblem {
  if (error instanceof GitHubRequestFailure) return error.problem
  if (error instanceof NetHttpError) {
    if (searchApi && error.status === 401) return 'api-auth'
    if (error.status === 403) return searchApi ? 'api-forbidden' : 'http-forbidden'
    if (error.status === 429) return searchApi ? 'api-rate-limit' : 'http-rate-limit'
    return 'request-failed'
  }
  if (!(error instanceof Error)) return 'request-failed'
  if (knownTransportCode(error, offlineCode)) return 'offline'
  if (knownTransportCode(error, connectionCode) || classifyNetError(error).errorKind === 'timeout') return 'unreachable'
  return 'request-failed'
}
