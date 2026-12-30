/** One set of redaction rules for backups, logs and debug output. */

export const REDACTED = '[REDACTED]'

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

export function redactWebhookUrls(input: string): string {
  return WEBHOOK_URL_PATTERNS.reduce((text, pattern) => text.replace(pattern, '[REDACTED_WEBHOOK_URL]'), input)
}

/** Values whose own shape gives them away. Safe on news text, because no headline looks like this. */
export function redactSecretTokens(input: string): string {
  return redactWebhookUrls(input)
    .replace(/(\b(?:https?|socks[45]?):\/\/)[^\s/@:"']+:[^\s/@"']+@/gi, '$1')
    .replace(/\bclipper-bridge-token:[A-Za-z0-9_-]+\b/gi, 'clipper-bridge-token:••••')
    .replace(/\bgnc_[A-Za-z0-9_-]{16,}\b/g, 'gnc_••••')
    .replace(/(X-GlassNews-Clipper-Token\s*[:=]\s*)[^\s"',;]+/gi, '$1••••')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}\b/gi, `$1${REDACTED}`)
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, `sk-${REDACTED}`)
    .replace(/\b(ghp_[A-Za-z0-9]{8,})\b/g, `ghp_${REDACTED}`)
    .replace(/\b(github_pat_[A-Za-z0-9_]{8,})\b/g, `github_pat_${REDACTED}`)
    .replace(/\b(glpat-[A-Za-z0-9_-]{8,})\b/g, `glpat-${REDACTED}`)
    .replace(/\b(AIza[0-9A-Za-z\-_]{20,})\b/g, `AIza${REDACTED}`)
}

const STRICT_NAMES = 'api[_-]?key|passw(?:or)?d|passphrase'
const NAMES = `${STRICT_NAMES}|authorization|secret|token`
const AUTH_SCHEME = /(authorization["']?\s*[:=]\s*["']?)(?:Basic|Digest|Token|ApiKey|Negotiate|GoogleLogin)\s+[^\r\n"'}]+/gi
const ESCAPED_JSON = new RegExp(`((?:${NAMES})\\\\+"\\s*:\\s*\\\\+")(?:(?!\\\\+")[^\\r\\n])+`, 'gi')
const DOUBLE_QUOTED = new RegExp(`((?:${NAMES})["']?\\s*[:=]\\s*")(?:[^"\\\\\\r\\n]|\\\\.)+"`, 'gi')
const SINGLE_QUOTED = new RegExp(`((?:${NAMES})["']?\\s*[:=]\\s*')(?:[^'\\\\\\r\\n]|\\\\.)+'`, 'gi')
/** `key=value` is unmistakable at any length. `key: value` also occurs in prose, so there it needs a long value. */
const ASSIGNED = new RegExp(`((?:${NAMES})["']?\\s*=\\s*)(?!["'\\[])[^\\s"',}\\]]+`, 'gi')
const LABELLED = new RegExp(`((?:${NAMES})["']?\\s*:\\s*)(?!["'\\[])[^\\s"',}\\]]{6,}`, 'gi')
const LABELLED_SHORT = new RegExp(`((?:${STRICT_NAMES})["']?\\s*:\\s*)(?!["'\\[])[!#-&(-+\\--\\\\^-|~]{1,5}(?![!#-&(-+\\--\\\\^-|~])`, 'gi')

function redactPlainText(input: string): string {
  return redactSecretTokens(input)
    .replace(AUTH_SCHEME, `$1${REDACTED}`)
    .replace(ESCAPED_JSON, `$1${REDACTED}`)
    .replace(DOUBLE_QUOTED, `$1${REDACTED}"`)
    .replace(SINGLE_QUOTED, `$1${REDACTED}'`)
    .replace(ASSIGNED, `$1${REDACTED}`)
    .replace(LABELLED, `$1${REDACTED}`)
    .replace(LABELLED_SHORT, `$1${REDACTED}`)
}

const SECRET_FIELD =
  /api[_-]?key|secret|passw(?:or)?d|passphrase|credential|authorization|cookie|private[_-]?key|access[_-]?key|github[_-]?pat|token$/i
const MEASURED_FIELD = /(?:count|budget|used|length|size|limit|ms)$/i

function isSecretValue(key: string, value: unknown): boolean {
  if (!SECRET_FIELD.test(key) || value == null || typeof value === 'boolean' || value === '') return false
  return !(typeof value === 'number' && MEASURED_FIELD.test(key))
}

/** Replaces the whole value of a secret field, however short, and cleans every other string inside. */
export function redactSecretFields(value: unknown, seen: Set<object> = new Set()): unknown {
  if (typeof value === 'string') return redactSecretText(value)
  if (!value || typeof value !== 'object') return value
  if (seen.has(value)) return '[Circular]'
  if ('toJSON' in value && typeof value.toJSON === 'function') return redactSecretFields(value.toJSON(), seen)
  seen.add(value)
  const cleaned = Array.isArray(value)
    ? value.map((item) => redactSecretFields(item, seen))
    : Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, isSecretValue(key, item) ? REDACTED : redactSecretFields(item, seen)]))
  seen.delete(value)
  return cleaned
}

/** Cleans free text. A JSON document is cleaned field by field and stays valid JSON. */
export function redactSecretText(input: string): string {
  if (/^\s*[{[]/.test(input)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(input)
    } catch {
      return redactPlainText(input)
    }
    const cleaned = JSON.stringify(redactSecretFields(parsed))
    return cleaned === JSON.stringify(parsed) ? input : cleaned
  }
  return redactPlainText(input)
}
