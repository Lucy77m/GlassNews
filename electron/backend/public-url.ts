import { isPrivateOrReservedHost } from './url-safety'

/**
 * 严格公网 http/https 校验（只读路由 `article` / `clip`、R37 回环桥与本地快照来源共用）：
 * 硬拒回环、私网、云元数据、IPv6 字面量、非标准端口、凭据与 file:/javascript:/data:。
 * 纯 Node 模块，不依赖 Electron，可被导入器与单元测试直接复用。
 */
export const MAX_PUBLIC_URL_LENGTH = 2048
const CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/

export function validatePublicArticleUrl(rawUrl: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!raw) return { ok: false, error: '缺少链接' }
  if (raw.length > MAX_PUBLIC_URL_LENGTH) return { ok: false, error: '链接过长' }
  if (!/^https?:\/\//i.test(raw)) return { ok: false, error: '仅允许 http/https 公网链接' }
  if (CONTROL_OR_SPACE.test(raw) || raw.includes('\\')) return { ok: false, error: '链接包含非法字符' }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: '链接格式无效' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅允许 http/https 公网链接' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '链接不得包含用户名或密码' }
  }
  if (parsed.host.indexOf('@') !== -1) {
    return { ok: false, error: '链接不得包含凭据' }
  }
  if (parsed.port !== '' && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: '仅允许标准端口 80/443' }
  }
  if (parsed.protocol === 'http:' && parsed.port === '443') {
    return { ok: false, error: '端口与协议不匹配' }
  }
  if (parsed.protocol === 'https:' && parsed.port === '80') {
    return { ok: false, error: '端口与协议不匹配' }
  }
  const host = parsed.hostname.toLowerCase()
  if (!host) return { ok: false, error: '链接缺少主机名' }
  if (host.includes('[') || host.includes(']') || host.includes(':')) {
    return { ok: false, error: '禁止使用 IPv6 字面量地址' }
  }
  if (host.endsWith('.')) return { ok: false, error: '主机名格式无效' }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: '禁止访问本机、内网或云元数据地址' }
  }
  if (!host.includes('.')) return { ok: false, error: '仅允许公网域名或公网 IP' }
  if (isPrivateOrReservedHost(host)) {
    return { ok: false, error: '禁止访问回环、私网或保留地址' }
  }
  return { ok: true, url: parsed.toString() }
}
