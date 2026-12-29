import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * 备份导出/恢复共用的脱敏与原子写入工具（密钥、Webhook URL、Cookie 与同步凭据一律剥离）。
 */

export const BACKUP_FORMAT = 'glassnews-backup' as const
export const BACKUP_SCHEMA_VERSION = 4 as const
export const SUPPORTED_BACKUP_SCHEMA_VERSIONS = [1, 2, 3, 4] as const
export const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024 // 50 MiB

const SECRET_KEY_PATTERN =
  /api[_-]?key|secret|token|password|passwd|credential|authorization|cookie|private[_-]?key|access[_-]?key|github[_-]?pat/i

const SECRET_VALUE_PATTERN =
  /(?:^|[\s=:"'?&])(?:gnc_[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._\-+/=]{8,}|sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_\-]{12,}|AIza[0-9A-Za-z\-_]{20,})/

const SENSITIVE_QUERY_PARAM_PATTERN =
  /^(?:api[_-]?key|apikey|token|access[_-]?token|private[_-]?token|secret|password|passwd|auth|key)$/i

export function sanitizeBackupUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) {
      parsed.username = ''
      parsed.password = ''
    }
    const keysToDelete: string[] = []
    parsed.searchParams.forEach((value, key) => {
      if (SENSITIVE_QUERY_PARAM_PATTERN.test(key) || SECRET_VALUE_PATTERN.test(value)) {
        keysToDelete.push(key)
      }
    })
    for (const key of keysToDelete) {
      parsed.searchParams.delete(key)
    }
    return parsed.toString()
  } catch {
    return SECRET_VALUE_PATTERN.test(trimmed) ? '' : trimmed
  }
}

const WEBHOOK_URL_REDACTION_PATTERNS: RegExp[] = [
  /https?:\/\/open\.(?:feishu|larksuite)\.(?:cn|com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]+/gi,
  /https?:\/\/oapi\.dingtalk\.com\/robot\/send\?[^\s"'<>]+/gi,
  /https?:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?[^\s"'<>]+/gi,
  /https?:\/\/api\.telegram\.org\/bot\d+:[A-Za-z0-9_-]+[^\s"'<>]*/gi,
  /https?:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/gi,
  /https?:\/\/api\.day\.app\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/ntfy\.sh\/[A-Za-z0-9_/-]+/gi,
]

export function redactWebhookUrls(input: string): string {
  let out = input
  for (const pattern of WEBHOOK_URL_REDACTION_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_WEBHOOK_URL]')
  }
  return out
}

export function redactNullableSecretText(value: string | null): string | null {
  if (value == null) return null
  return redactWebhookUrls(value)
    .replace(/\bclipper-bridge-token:[A-Za-z0-9_-]+\b/gi, 'clipper-bridge-token:••••')
    .replace(/\bgnc_[A-Za-z0-9_-]{16,}\b/g, 'gnc_••••')
    .replace(/(X-GlassNews-Clipper-Token\s*[:=]\s*)[^\s"',;]+/gi, '$1••••')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}\b/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, 'sk-[REDACTED]')
    .replace(/\b(ghp_[A-Za-z0-9]{8,})\b/g, 'ghp_[REDACTED]')
    .replace(/\b(github_pat_[A-Za-z0-9_]{8,})\b/g, 'github_pat_[REDACTED]')
    .replace(/\b(glpat-[A-Za-z0-9_-]{8,})\b/g, 'glpat-[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z\-_]{20,})\b/g, 'AIza[REDACTED]')
    .replace(
      /(["']?(?:api[_-]?key|authorization|x-api-key|secret|token|password)["']?\s*[:=]\s*["']?)([^\s"',}\]]{6,})/gi,
      '$1[REDACTED]',
    )
}

export function sanitizeSwarmPayloadJson(raw: string | null): string | null {
  if (raw == null) return null
  // 推演文档是 JSON 文本：做密钥样式文本脱敏，保持 JSON 结构仍可解析。
  return redactNullableSecretText(raw)
}

export function sanitizeBriefingPayloadJson(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson) as unknown
    if (!isPlainObject(parsed)) return '{}'
    const cleaned = stripSecretsDeep(parsed) as Record<string, unknown>
    if (typeof cleaned.aiPolishedLead === 'string') {
      cleaned.aiPolishedLead = redactNullableSecretText(cleaned.aiPolishedLead) ?? ''
    }
    if (typeof cleaned.leadSummary === 'string') {
      cleaned.leadSummary = redactNullableSecretText(cleaned.leadSummary) ?? ''
    }
    if (Array.isArray(cleaned.topTopics)) {
      cleaned.topTopics = cleaned.topTopics.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.leadUrl === 'string' ? { leadUrl: sanitizeBackupUrl(entry.leadUrl) } : {}),
        }
      })
    }
    if (Array.isArray(cleaned.keywordHits)) {
      cleaned.keywordHits = cleaned.keywordHits.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.url === 'string' ? { url: sanitizeBackupUrl(entry.url) } : {}),
        }
      })
    }
    if (Array.isArray(cleaned.githubReleases)) {
      cleaned.githubReleases = cleaned.githubReleases.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.url === 'string' ? { url: sanitizeBackupUrl(entry.url) } : {}),
        }
      })
    }
    return JSON.stringify(cleaned)
  } catch {
    return '{}'
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function atomicWriteUtf8(filePath: string, content: string): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`
  try {
    writeFileSync(tempPath, content, 'utf8')
    renameSync(tempPath, filePath)
  } catch (error) {
    try {
      rmSync(tempPath, { force: true })
    } catch {
      // Ignore temp cleanup failure
    }
    throw error
  }
}

export function stripSecretsDeep<T>(value: T): T {
  if (typeof value === 'string') {
    const redacted = redactWebhookUrls(value)
    if (redacted !== value) return redacted as unknown as T
    if (SECRET_VALUE_PATTERN.test(value)) {
      return '' as unknown as T
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item)) as unknown as T
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value)) {
      if (key === 'stability_events' || key === 'health_snapshots') continue
      if (SECRET_KEY_PATTERN.test(key)) {
        continue
      }
      if (key === 'automation') {
        out[key] = sanitizeAutomationForBackup(val)
        continue
      }
      if (key === 'clipperBridge' && isPlainObject(val)) {
        // R37：Backup v4 永不携带回环桥配对口令，导出时强制关闭并清空口令标记。
        const rawPort = Number(val.port)
        const port = Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? rawPort : 47621
        out[key] = { enabled: false, port, hasTokenConfigured: false }
        continue
      }
      if (key === 'vault') {
        out[key] = sanitizeVaultForBackup(val)
        continue
      }
      if (key === 'tts' && isPlainObject(val)) {
        const cleanTts = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanTts.apiKey
        cleanTts.hasLocalKeyConfigured = false
        cleanTts.hasCloudKeyConfigured = false
        out[key] = cleanTts
        continue
      }
      if (key === 'searchProviders' && isPlainObject(val)) {
        const cleanProviders = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanProviders.apiKey
        out[key] = cleanProviders
        continue
      }
      if (key === 'smtp' && isPlainObject(val)) {
        const cleanSmtp = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanSmtp.password
        delete cleanSmtp.pass
        cleanSmtp.hasPasswordConfigured = false
        out[key] = cleanSmtp
        continue
      }
      if (key === 'sync' && isPlainObject(val)) {
        const cleanSync = stripSecretsDeep(val) as Record<string, unknown>
        cleanSync.hasPassphraseConfigured = false
        if (isPlainObject(cleanSync.webdav)) {
          const webdav = { ...cleanSync.webdav }
          delete webdav.password
          delete webdav.secret
          webdav.hasSecretConfigured = false
          cleanSync.webdav = webdav
        }
        out[key] = cleanSync
        continue
      }
      out[key] = stripSecretsDeep(val)
    }
    return out as T
  }
  return value
}

export function sanitizeVaultForBackup(value: unknown): unknown {
  if (!isPlainObject(value)) return stripSecretsDeep(value)
  const cleaned = stripSecretsDeep(value) as Record<string, unknown>
  if (isPlainObject(cleaned.siyuan)) {
    const siyuan = { ...cleaned.siyuan }
    delete siyuan.token
    delete siyuan.apiToken
    siyuan.hasTokenConfigured = false
    cleaned.siyuan = siyuan
  }
  return cleaned
}

export function sanitizeAutomationForBackup(value: unknown): unknown {
  if (!isPlainObject(value)) return stripSecretsDeep(value)
  const cleaned = stripSecretsDeep(value) as Record<string, unknown>
  if (Array.isArray(cleaned.webhooks)) {
    cleaned.webhooks = cleaned.webhooks.map((item) =>
      isPlainObject(item) ? { ...item, hasSecretConfigured: false } : item,
    )
  }
  return cleaned
}
