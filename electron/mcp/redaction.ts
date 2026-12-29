const SECRET_KEY_PATTERN = /secret|apikey|api_key|token|authorization|cookie|password|passwd|passphrase|credential|githubpat|github_pat|(^|[^a-z])pat($|[^a-z])/i
const SAFE_METRIC_KEYS = new Set([
  'tokenBudget',
  'tokensUsed',
  'usageEstimated',
  'hasSecretConfigured',
  'hasTokenConfigured',
  'hasCloudKeyConfigured',
  'hasLocalKeyConfigured',
  'hasApiKeyConfigured',
  'hasPasswordConfigured',
  'hasPassphraseConfigured',
  'hasFeedSyncSecretConfigured',
  'hasWebdavSecretConfigured',
  'hasSmtpSecretConfigured',
  'passphraseProtected',
])

const WEBHOOK_URL_PATTERNS: RegExp[] = [
  /https?:\/\/open\.(?:feishu|larksuite)\.(?:cn|com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]+/gi,
  /https?:\/\/oapi\.dingtalk\.com\/robot\/send\?[^\s"'<>]+/gi,
  /https?:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?[^\s"'<>]+/gi,
  /https?:\/\/api\.telegram\.org\/bot\d+:[A-Za-z0-9_-]+[^\s"'<>]*/gi,
  /https?:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/gi,
  /https?:\/\/api\.day\.app\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/ntfy\.sh\/[A-Za-z0-9_/-]+/gi,
]

export function redactSensitiveText(input: string): string {
  let out = String(input ?? '')
  if (!out) return out
  for (const pattern of WEBHOOK_URL_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_WEBHOOK_URL]')
  }
  out = out.replace(/\bwebhook-secret:[A-Za-z0-9_-]+\b/gi, 'webhook-secret:••••')
  out = out.replace(/\btts-api-key:[A-Za-z0-9_-]+\b/gi, 'tts-api-key:••••')
  out = out.replace(/\bsearch-api-key:[A-Za-z0-9_-]+\b/gi, 'search-api-key:••••')
  out = out.replace(/\bembedding-rerank-api-key:[A-Za-z0-9_-]+\b/gi, 'embedding-rerank-api-key:••••')
  out = out.replace(/\bfeed-sync-secret:[A-Za-z0-9_-]+\b/gi, 'feed-sync-secret:••••')
  out = out.replace(/\bwebdav-sync-secret:[A-Za-z0-9_-]+\b/gi, 'webdav-sync-secret:••••')
  out = out.replace(/\bsmtp-secret:[A-Za-z0-9_-]+\b/gi, 'smtp-secret:••••')
  out = out.replace(/\bsync-passphrase:[A-Za-z0-9_-]+\b/gi, 'sync-passphrase:••••')
  out = out.replace(/\bclipper-bridge-token:[A-Za-z0-9_-]+\b/gi, 'clipper-bridge-token:••••')
  out = out.replace(/\bgnc_[A-Za-z0-9_-]{16,}\b/g, 'gnc_••••')
  out = out.replace(/(X-GlassNews-Clipper-Token\s*[:=]\s*)[^\s"',;]+/gi, '$1••••')
  out = out.replace(/\btvly-[A-Za-z0-9_-]{6,}\b/gi, '••••')
  out = out.replace(/\bBSA[A-Za-z0-9_-]{8,}\b/g, '••••')
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
  out = out.replace(/\bBasic\s+[A-Za-z0-9+/=]{6,}/gi, 'Basic ••••')
  out = out.replace(/GoogleLogin\s+auth=[A-Za-z0-9._~+/=-]+/gi, 'GoogleLogin auth=••••')
  out = out.replace(/(X-Auth-Token\s*[:=]\s*)[^\s"',;]+/gi, '$1••••')
  out = out.replace(/Authorization\s*:\s*Token\s+[A-Za-z0-9._~+/=-]+/gi, 'Authorization: Token ••••')
  out = out.replace(/\bsiyuan-api-token\b/gi, '••••')
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{10,}\b/gi, '••••')
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{10,}\b/gi, '••••')
  out = out.replace(/\b(?:sk|pk|rk|ak|gsk|xai|api|key)[-_][A-Za-z0-9_-]{6,}\b/gi, '••••')
  out = out.replace(/\b[A-Fa-f0-9]{48,}\b/g, '••••')
  out = out.replace(/credentials\.enc/gi, '••••(credentials)')
  out = out.replace(/github-pat/gi, '••••')
  out = out.replace(/persist:reader-web/gi, '••••(reader-session)')
  out = out.replace(/(?:Set-Cookie|Cookie)\s*:\s*[^\r\n]+/gi, 'Cookie: ••••')
  // C-12：MCP 出口不得泄露本机绝对路径与栈帧（Windows 盘符/UNC/file URL/常见 POSIX 用户目录）。
  out = out.replace(/\bfile:\/\/\/[^\s"'<>)\]]+/gi, '[LOCAL_PATH]')
  out = out.replace(/\b[A-Za-z]:\\[^\s"'<>|]+/g, (match) => {
    const stackSuffix = match.match(/^(?:[^\s:]+):\d+:\d+$/)?.[0]
    return stackSuffix ? '[LOCAL_PATH]:line:col' : '[LOCAL_PATH]'
  })
  out = out.replace(/\\\\[A-Za-z0-9_.-]+\\[^\s"'<>|]+/g, '[LOCAL_PATH]')
  out = out.replace(/(^|[^A-Za-z0-9_:])\/(?:Users|home|root|tmp|private|var|opt|mnt|srv|Volumes)\/[^\s"'<>`]+/g, '$1[LOCAL_PATH]')
  return out
}

/**
 * 递归硬脱敏：任何出口载荷都必须经过这里，剥离 API Key / Cookie / Authorization /
 * credentials.enc / github-pat / MCP Bearer Token 等敏感信息。
 */
export function redactSensitivePayload<T>(value: T, depth = 0): T {
  if (depth > 12) return '••••' as unknown as T
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactSensitiveText(value) as unknown as T
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitivePayload(item, depth + 1)) as unknown as T
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!SAFE_METRIC_KEYS.has(key) && SECRET_KEY_PATTERN.test(key)) {
        out[key] = entry === undefined || entry === null ? entry : '••••'
        continue
      }
      out[key] = redactSensitivePayload(entry, depth + 1)
    }
    return out as unknown as T
  }
  return value
}
