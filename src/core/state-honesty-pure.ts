/**
 * R29 W2 shared pure core: state honesty & failure explainability helpers.
 * Zero Node / Electron / DOM imports — shared by main process and renderer.
 */

export type SignalAvailabilityCluster = {
  lifecycleBadges?: readonly string[]
  maxRankDelta?: number
  cnStances?: readonly unknown[]
  enStances?: readonly unknown[]
}

/** 是否具备真实飙升证据（排名跃升 ≥5 或多轮确认的新增平台跃变徽章）。 */
export function hasSurgingEvidence(cluster: Pick<SignalAvailabilityCluster, 'lifecycleBadges' | 'maxRankDelta'>): boolean {
  return Boolean(cluster.lifecycleBadges?.includes('surging')) || Number(cluster.maxRankDelta ?? 0) >= 5
}

/** 是否存在中英双语同题数据（用于温差对比与「按温差」排序解锁）。 */
export function hasBilingualTopic(cluster: Pick<SignalAvailabilityCluster, 'cnStances' | 'enStances'>): boolean {
  return Boolean(cluster.cnStances && cluster.cnStances.length > 0) && Boolean(cluster.enStances && cluster.enStances.length > 0)
}

export type ReaderWebErrorCategory =
  | 'certificate'
  | 'timeout'
  | 'proxy'
  | 'connection'
  | 'dns'
  | 'offline'
  | 'blocked'
  | 'unknown'

export type ReaderWebErrorInfo = {
  category: ReaderWebErrorCategory
  /** 保留原始错误码 / 描述作为次要详情。 */
  code: string
}

const NUMERIC_NET_ERRORS: Record<number, string> = {
  '-3': 'ERR_ABORTED',
  '-7': 'ERR_TIMED_OUT',
  '-8': 'ERR_CONNECTION_TIMED_OUT',
  '-20': 'ERR_BLOCKED_BY_CLIENT',
  '-21': 'ERR_NETWORK_CHANGED',
  '-100': 'ERR_CONNECTION_CLOSED',
  '-101': 'ERR_CONNECTION_RESET',
  '-102': 'ERR_CONNECTION_REFUSED',
  '-103': 'ERR_CONNECTION_ABORTED',
  '-104': 'ERR_CONNECTION_FAILED',
  '-105': 'ERR_NAME_NOT_RESOLVED',
  '-106': 'ERR_INTERNET_DISCONNECTED',
  '-109': 'ERR_ADDRESS_UNREACHABLE',
  '-111': 'ERR_TUNNEL_CONNECTION_FAILED',
  '-130': 'ERR_PROXY_CONNECTION_FAILED',
  '-137': 'ERR_NAME_RESOLUTION_FAILED',
  '-200': 'ERR_CERT_COMMON_NAME_INVALID',
  '-201': 'ERR_CERT_DATE_INVALID',
  '-202': 'ERR_CERT_AUTHORITY_INVALID',
  '-203': 'ERR_CERT_CONTAINS_ERRORS',
  '-204': 'ERR_CERT_NO_REVOCATION_MECHANISM',
  '-210': 'ERR_CERT_NAME_CONSTRAINTS_VIOLATION',
}

/** 主进程把 Chromium 数值错误码 / 描述统一成可解释的错误码字符串。 */
export function normalizeReaderWebErrorCode(rawDescription: string, numericCode?: number, message?: string): string {
  const sources = [rawDescription, message].filter((value): value is string => typeof value === 'string' && value.length > 0)
  for (const source of sources) {
    if (source.trim() === 'proxy-failed') return 'proxy-failed'
    const match = source.match(/ERR_[A-Z0-9_]+/)
    if (match) return match[0]
  }
  if (numericCode != null && Number.isFinite(numericCode)) {
    const known = NUMERIC_NET_ERRORS[numericCode]
    if (known) return known
    if (numericCode <= -200 && numericCode >= -299) return 'ERR_CERT_INVALID'
    if (numericCode === -110) return 'ERR_PROXY_AUTH_UNSUPPORTED'
    return `ERR_${Math.abs(Math.round(numericCode))}`
  }
  const first = sources[0]?.trim()
  return first || 'ERR_FAILED'
}

/** 将原貌网页加载错误码 / 描述归类为四语人话类别。 */
export function classifyReaderWebError(raw?: string): ReaderWebErrorInfo {
  const code = (raw ?? '').trim()
  const upper = code.toUpperCase()
  if (/PROXY|TUNNEL/.test(upper)) return { category: 'proxy', code }
  if (/CERT|SSL/.test(upper)) return { category: 'certificate', code }
  if (/TIMED_OUT|TIMEOUT/.test(upper)) return { category: 'timeout', code }
  if (/NAME_NOT_RESOLVED|NAME_RESOLUTION/.test(upper)) return { category: 'dns', code }
  if (/INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE/.test(upper)) return { category: 'offline', code }
  if (/CONNECTION_|EMPTY_RESPONSE|SOCKET_/.test(upper)) return { category: 'connection', code }
  if (/ABORTED|BLOCKED/.test(upper)) return { category: 'blocked', code }
  if (code === 'proxy-failed') return { category: 'proxy', code }
  return { category: 'unknown', code }
}

export type SyncFailureCategory =
  | 'certificate'
  | 'proxy'
  | 'timeout'
  | 'auth'
  | 'rate_limit'
  | 'dns'
  | 'network'
  | 'empty'
  | 'unknown'

export type SyncProgressEvent = {
  phase: 'start' | 'running' | 'done'
  completed: number
  total: number
  networkMode: 'global' | 'cn-direct'
  currentLabel?: string
}

/** 分阶段同步进度计数器：start → 每次 step 递增 → done，回调异常不影响同步。 */
export function createSyncProgressTracker(
  networkMode: 'global' | 'cn-direct',
  total: number,
  onProgress?: (event: SyncProgressEvent) => void,
) {
  const safeTotal = Math.max(0, total)
  let completed = 0
  const emit = (phase: SyncProgressEvent['phase'], currentLabel?: string) => {
    try {
      onProgress?.({
        phase,
        completed: Math.min(completed, safeTotal),
        total: safeTotal,
        networkMode,
        ...(currentLabel ? { currentLabel } : {}),
      })
    } catch {
      // 进度广播失败不得阻断同步
    }
  }
  return {
    start(currentLabel?: string) {
      completed = 0
      emit('start', currentLabel)
    },
    step(currentLabel?: string) {
      completed = Math.min(safeTotal, completed + 1)
      emit(completed >= safeTotal ? 'done' : 'running', currentLabel)
    },
    finish() {
      completed = safeTotal
      emit('done')
    },
    get completed() {
      return completed
    },
  }
}

/** 将同步失败的原始错误 / errorKind 归类为可归因类别（证书 / 代理 / 超时等）。 */
export function classifySyncFailure(error?: string, errorKind?: string): SyncFailureCategory {
  const text = `${error ?? ''} ${errorKind ?? ''}`.toLowerCase()
  if (/cert|ssl|tls|证书|自签名/.test(text)) return 'certificate'
  if (/proxy|tunnel|代理|socks/.test(text)) return 'proxy'
  if (/timeout|timed out|timed_out|etimedout|超时/.test(text)) return 'timeout'
  if (/\b401\b|\b403\b|unauthor|forbidden|api key|密钥|鉴权/.test(text)) return 'auth'
  if (/\b429\b|rate limit|too many requests|限流/.test(text)) return 'rate_limit'
  if (/enotfound|eai_again|name_not_resolved|dns|解析/.test(text)) return 'dns'
  if (/返回 0 条|未解析到|empty|parse_empty|条目为空/.test(text)) return 'empty'
  if (/econn|fetch failed|network|socket|连接|network/.test(text)) return 'network'
  return 'unknown'
}
