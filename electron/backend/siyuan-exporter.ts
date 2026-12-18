import type {
  SiyuanExportResult,
  SiyuanNotebook,
  SiyuanTestResult,
} from '../../src/contracts/dossier'
import { appendDeepLinkToMarkdown, buildExportDeepLink } from '../deep-link-format'

export const DEFAULT_SIYUAN_BASE_URL = ['http:', '', '127.0.0.1:6806'].join('/')
const SIYUAN_TIMEOUT_MS = 8_000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export interface SiyuanBaseUrlValidation {
  ok: boolean
  normalizedOrigin?: string
  error?: string
}

/**
 * Strictly enforce loopback-only HTTP endpoints for local SiYuan Kernel API.
 * Never allow remote domains, private LAN IPs, HTTPS remote hosts, credentials in URL,
 * or non-HTTP schemes.
 */
export function validateSiyuanBaseUrl(rawUrl: string): SiyuanBaseUrlValidation {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed) {
    return { ok: false, error: '请填写本机思源笔记接口地址' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: '思源笔记接口地址格式无效' }
  }

  if (parsed.protocol !== 'http:') {
    return { ok: false, error: '思源笔记仅允许本机 HTTP 回环地址（127.0.0.1 / localhost / [::1]）' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '思源笔记接口地址不允许包含用户名或密码' }
  }
  const hostname = parsed.hostname.toLowerCase()
  if (!LOOPBACK_HOSTS.has(hostname)) {
    return { ok: false, error: '出于安全边界，思源笔记导出仅允许本机回环地址（127.0.0.1 / localhost / [::1]）' }
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: '思源笔记接口地址不应包含查询参数或锚点' }
  }

  return { ok: true, normalizedOrigin: parsed.origin }
}

function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const cleanToken = String(token ?? '').trim()
  if (cleanToken) {
    headers.Authorization = `Token ${cleanToken}`
  }
  return headers
}

function sanitizeSiyuanDocSegment(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\.\.+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return cleaned || fallback
}

export function buildSiyuanDocPath(basePath: string | undefined, title: string): string {
  const rawSegments = String(basePath ?? '/GlassNews/Dossiers')
    .split('/')
    .map((segment) => sanitizeSiyuanDocSegment(segment, ''))
    .filter(Boolean)
  const safeBase = rawSegments.length > 0 ? rawSegments : ['GlassNews', 'Dossiers']
  const safeTitle = sanitizeSiyuanDocSegment(title, '选题单')
  return `/${[...safeBase, safeTitle].join('/')}`
}

async function postSiyuanApi<T>(
  origin: string,
  apiPath: string,
  body: Record<string, unknown>,
  token?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const endpoint = `${origin}${apiPath}`
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(SIYUAN_TIMEOUT_MS),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: '思源笔记 API Token 鉴权失败，请检查设置中的 Token' }
      }
      return { ok: false, error: `思源笔记接口返回状态 ${response.status}` }
    }

    const json = (await response.json()) as {
      code?: number
      msg?: string
      data?: T
    }
    if (typeof json?.code === 'number' && json.code !== 0) {
      return { ok: false, error: json.msg || `思源笔记返回错误码 ${json.code}` }
    }
    return { ok: true, data: json.data as T }
  } catch (error) {
    const detail = error instanceof Error ? error.message : '连接失败'
    if (/redirect/i.test(detail)) {
      return { ok: false, error: '已阻止思源笔记接口重定向，请确认目标为本机思源服务' }
    }
    if (/abort|timeout/i.test(detail)) {
      return { ok: false, error: '连接本机思源笔记超时（8 秒），请确认思源笔记已启动' }
    }
    return { ok: false, error: `无法连接本机思源笔记（${detail}）` }
  }
}

export async function listSiyuanNotebooks(
  baseUrl: string,
  token?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; notebooks: SiyuanNotebook[]; error?: string }> {
  const check = validateSiyuanBaseUrl(baseUrl)
  if (!check.ok || !check.normalizedOrigin) {
    return { ok: false, notebooks: [], error: check.error }
  }

  const res = await postSiyuanApi<{ notebooks?: Array<{ id?: string; name?: string; closed?: boolean }> }>(
    check.normalizedOrigin,
    '/api/notebook/lsNotebooks',
    {},
    token,
    fetchImpl,
  )
  if (!res.ok) {
    return { ok: false, notebooks: [], error: res.error }
  }
  const notebooks: SiyuanNotebook[] = (res.data?.notebooks ?? [])
    .filter((item): item is { id: string; name: string; closed?: boolean } =>
      typeof item?.id === 'string' && typeof item?.name === 'string',
    )
    .map((item) => ({
      id: item.id,
      name: item.name,
      closed: Boolean(item.closed),
    }))
  return { ok: true, notebooks }
}

export async function testSiyuanConnection(
  baseUrl: string,
  token?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SiyuanTestResult> {
  const check = validateSiyuanBaseUrl(baseUrl)
  if (!check.ok || !check.normalizedOrigin) {
    return { ok: false, error: check.error }
  }

  const versionRes = await postSiyuanApi<string>(
    check.normalizedOrigin,
    '/api/system/version',
    {},
    token,
    fetchImpl,
  )
  if (!versionRes.ok) {
    return { ok: false, error: versionRes.error }
  }

  const notebooksRes = await listSiyuanNotebooks(check.normalizedOrigin, token, fetchImpl)
  return {
    ok: true,
    version: typeof versionRes.data === 'string' ? versionRes.data : String(versionRes.data ?? ''),
    notebooks: notebooksRes.ok ? notebooksRes.notebooks : [],
  }
}

export async function exportDossierToSiyuan(
  input: {
    baseUrl: string
    token?: string
    notebookId: string
    basePath?: string
    title: string
    markdown: string
    glassnewsId?: string
    includeDeepLink?: boolean
  },
  fetchImpl: typeof fetch = fetch,
): Promise<SiyuanExportResult> {
  const check = validateSiyuanBaseUrl(input.baseUrl)
  if (!check.ok || !check.normalizedOrigin) {
    return { ok: false, error: check.error }
  }
  const notebookId = String(input.notebookId ?? '').trim()
  if (!notebookId) {
    return { ok: false, error: '请先选择目标思源笔记本' }
  }
  const docPath = buildSiyuanDocPath(input.basePath, input.title)
  const deepLink = input.includeDeepLink === false
    ? undefined
    : buildExportDeepLink({ kind: 'dossier', glassnewsId: input.glassnewsId })
  const res = await postSiyuanApi<string>(
    check.normalizedOrigin,
    '/api/filetree/createDocWithMd',
    {
      notebook: notebookId,
      path: docPath,
      markdown: appendDeepLinkToMarkdown(input.markdown, deepLink),
    },
    input.token,
    fetchImpl,
  )
  if (!res.ok) {
    return { ok: false, error: res.error }
  }
  return {
    ok: true,
    docId: typeof res.data === 'string' ? res.data : undefined,
    docPath,
    notebookId,
  }
}
