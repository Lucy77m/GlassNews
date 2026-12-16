/** Webhook 出口 URL 协议与 SSRF 护栏（纯 TypeScript，无 Electron 依赖）。 */

const BLOCKED_HOSTNAMES = new Set([
  '169.254.169.254',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata',
  '[::]',
  '::',
])

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function isPrivateIpv4(hostname: string): boolean {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const parts = match.slice(1).map(Number)
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts as [number, number, number, number]
  if (a === 10) return true
  if (a === 127) return true
  if (a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  return false
}

export type WebhookUrlValidation =
  | { ok: true; url: URL }
  | { ok: false; error: string }

export function validateWebhookEndpointUrl(rawUrl: string): WebhookUrlValidation {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed || trimmed.length > 2048) return { ok: false, error: 'Webhook 地址为空或过长' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: 'Webhook 地址格式无效' }
  }
  const protocol = parsed.protocol.toLowerCase()
  if (protocol === 'file:' || protocol === 'javascript:' || protocol === 'data:' || protocol === 'ftp:') {
    return { ok: false, error: `已拒绝不安全的 Webhook 协议：${protocol}` }
  }
  if (protocol !== 'https:' && protocol !== 'http:') {
    return { ok: false, error: 'Webhook 仅允许 https:// 或本机 http:// 回环地址' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook 地址不得内嵌用户名或密码' }
  }
  const hostname = parsed.hostname.toLowerCase()
  if (!hostname) return { ok: false, error: 'Webhook 地址缺少主机名' }
  const isLoopback = LOOPBACK_HOSTS.has(hostname) || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, error: '已拒绝云元数据或无效主机地址' }
  }
  if (hostname === '0.0.0.0' || hostname === '::' || hostname === '[::]') {
    return { ok: false, error: '已拒绝 0.0.0.0 或未指定地址' }
  }
  if (hostname.startsWith('169.254.') || hostname.startsWith('fe80:') || hostname.startsWith('[fe80:')) {
    return { ok: false, error: '已拒绝链路本地或云元数据地址' }
  }
  if (hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    return { ok: false, error: '已拒绝内网主机地址' }
  }
  if (protocol === 'http:') {
    if (!isLoopback) {
      return { ok: false, error: '公网 Webhook 必须使用 https://；http:// 仅限本机回环地址' }
    }
    return { ok: true, url: parsed }
  }
  // https: 拒绝私网/链路本地 IP（回环 https 亦允许）
  if (!isLoopback && (isPrivateIpv4(hostname) || hostname.startsWith('['))) {
    return { ok: false, error: '已拒绝私网或保留 IP 地址' }
  }
  if (isPrivateIpv4(hostname)) {
    return { ok: false, error: '已拒绝私网 IP 地址' }
  }
  return { ok: true, url: parsed }
}
