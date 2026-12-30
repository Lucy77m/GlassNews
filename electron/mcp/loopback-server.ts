import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { AGENT_MCP_SERVER_NAME, AGENT_MCP_SERVER_VERSION } from '../../src/contracts/agent'
import type { ToolEnvelope } from './core-service'
import type { GlassNewsCoreService } from './core-service'
import { createMcpProtocolHandler, type JsonRpcResponse } from './protocol'
import { MCP_RESOURCE_DEFINITIONS, MCP_TOOL_DEFINITIONS } from './tools-registry'

export const LOOPBACK_AGENT_HOST = '127.0.0.1'
export const MAX_LOOPBACK_BODY_BYTES = 1_048_576

export function assertLoopbackBindHost(host: string | undefined): void {
  if (host !== undefined && host !== LOOPBACK_AGENT_HOST) {
    throw new Error(`Agent 回环服务只允许绑定 ${LOOPBACK_AGENT_HOST}，拒绝监听 ${host}。`)
  }
}

/** 常量时间比较：双方先做 SHA-256 归一为等长摘要，再 timingSafeEqual。 */
export function timingSafeTokenEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false
  const a = createHash('sha256').update(provided, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}

export function hasCrossOriginHeader(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  return typeof origin === 'string' && origin.trim().length > 0
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(body)
}

function sendToolEnvelope(res: ServerResponse, status: number, envelope: ToolEnvelope): void {
  sendJson(res, status, envelope)
}

async function readRequestBody(req: IncomingMessage): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  return new Promise((resolve) => {
    let size = 0
    const chunks: Buffer[] = []
    let settled = false
    const finish = (value: { ok: true; text: string } | { ok: false; status: number; message: string }) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_LOOPBACK_BODY_BYTES) {
        finish({ ok: false, status: 413, message: '请求体超过 1 MB 限制' })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => finish({ ok: true, text: Buffer.concat(chunks).toString('utf8') }))
    req.on('error', () => finish({ ok: false, status: 400, message: '读取请求体失败' }))
  })
}

export interface LoopbackServerOptions {
  port: number
  core: GlassNewsCoreService
  getToken: () => string | null
  host?: string
  version?: string
  onInternalError?: (error: unknown) => void
}

export interface LoopbackServerHandle {
  ok: boolean
  host: typeof LOOPBACK_AGENT_HOST
  port: number
  url: string
  error?: string
  close(): Promise<void>
}

export async function startLoopbackAgentServer(options: LoopbackServerOptions): Promise<LoopbackServerHandle> {
  assertLoopbackBindHost(options.host)
  const host = LOOPBACK_AGENT_HOST
  const version = options.version ?? AGENT_MCP_SERVER_VERSION
  const protocol = createMcpProtocolHandler({ core: options.core })
  const requestedPort = Number.isInteger(options.port) && options.port >= 1024 && options.port <= 65535 ? options.port : 18421

  // One bounded window for the sole loopback peer, shared across Host aliases.
  const failures: number[] = []
  const server = createServer((req, res) => {
    void handleRequest(req, res).catch((error) => {
      const message = '服务器内部错误'
      options.onInternalError?.(error)
      sendJson(res, 500, { ok: false, error: { code: 'INTERNAL_ERROR', message } })
    })
  })

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const authority = req.headers.host?.toLowerCase()
    if (req.headersDistinct.host?.length !== 1 ||
        (authority !== `${host}:${activePort}` && authority !== `localhost:${activePort}`)) {
      sendJson(res, 403, { ok: false, error: { code: 'HOST_FORBIDDEN', message: '无效的 Host' } })
      return
    }
    if (hasCrossOriginHeader(req)) {
      sendToolEnvelope(res, 403, { ok: false, error: { code: 'ORIGIN_FORBIDDEN', message: '拒绝任何携带 Origin 头的跨域请求。' } })
      return
    }
    const method = (req.method ?? 'GET').toUpperCase()
    const rawUrl = req.url ?? '/'
    let parsedUrl: URL
    try {
      parsedUrl = new URL(rawUrl, `http://${host}`)
    } catch {
      sendToolEnvelope(res, 400, { ok: false, error: { code: 'BAD_REQUEST', message: '无效请求路径' } })
      return
    }
    const pathname = parsedUrl.pathname

    if (pathname === '/api/v1/health') {
      if (method !== 'GET') {
        sendToolEnvelope(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET' } })
        return
      }
      sendJson(res, 200, { ok: true, service: AGENT_MCP_SERVER_NAME, version, port: activePort })
      return
    }

    const now = performance.now()
    const windowMs = 60_000
    while (failures.length && now - failures[0] >= windowMs) failures.shift()
    if (failures.length >= 10) {
      res.setHeader('Retry-After', Math.ceil((windowMs - now + failures[0]) / 1000))
      await new Promise(resolve => setTimeout(resolve, 100))
      sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: '鉴权失败次数过多，请稍后重试。' } })
      return
    }
    const authHeader = req.headers.authorization
    const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null
    const token = options.getToken()
    if (!match || !token || !timingSafeTokenEqual(match[1].trim(), token)) {
      failures.push(now)
      res.setHeader('WWW-Authenticate', 'Bearer realm="glassnews-agent"')
      sendToolEnvelope(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: '缺少或无效的 Bearer Token。' } })
      return
    }

    if (method === 'OPTIONS') {
      sendToolEnvelope(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '不允许跨域预检请求' } })
      return
    }

    if (pathname === '/mcp') {
      if (method !== 'POST') {
        sendToolEnvelope(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'MCP 端点仅支持 POST' } })
        return
      }
      const body = await readRequestBody(req)
      if (!body.ok) {
        sendToolEnvelope(res, body.status, { ok: false, error: { code: 'BAD_REQUEST', message: body.message } })
        return
      }
      let payload: unknown
      try {
        payload = JSON.parse(body.text)
      } catch {
        const parseError: JsonRpcResponse = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
        sendJson(res, 400, parseError)
        return
      }
      const response = await protocol.handlePayload(payload)
      if (response === null) {
        res.statusCode = 202
        res.setHeader('Cache-Control', 'no-store')
        res.end()
        return
      }
      sendJson(res, 200, response)
      return
    }

    if (pathname === '/api/v1/tools' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        data: {
          tools: MCP_TOOL_DEFINITIONS.map((tool) => ({ name: tool.name, title: tool.title, access: tool.access, description: tool.description })),
        },
      })
      return
    }

    if (pathname === '/api/v1/resources' && method === 'GET') {
      sendJson(res, 200, { ok: true, data: { resources: MCP_RESOURCE_DEFINITIONS } })
      return
    }

    if (pathname === '/api/v1/status' && method === 'GET') {
      const core = options.core
      sendJson(res, 200, typeof core.describeCliStatus === 'function' ? core.describeCliStatus() : { ok: true, data: {} })
      return
    }

    if (pathname === '/api/v1/resources/read' && method === 'GET') {
      const uri = parsedUrl.searchParams.get('uri') ?? ''
      sendToolEnvelope(res, 200, await options.core.readResource(uri))
      return
    }

    const apiMatch = pathname.match(/^\/api\/v1\/([a-z][a-z0-9_]*)$/)
    if (apiMatch && method === 'POST') {
      const body = await readRequestBody(req)
      if (!body.ok) {
        sendToolEnvelope(res, body.status, { ok: false, error: { code: 'BAD_REQUEST', message: body.message } })
        return
      }
      let args: unknown = {}
      if (body.text.trim()) {
        try {
          args = JSON.parse(body.text)
        } catch {
          sendToolEnvelope(res, 400, { ok: false, error: { code: 'BAD_REQUEST', message: '请求体不是合法 JSON' } })
          return
        }
      }
      const envelope = await options.core.callTool(apiMatch[1], args)
      sendToolEnvelope(res, 200, envelope)
      return
    }

    sendToolEnvelope(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: '未知路由' } })
  }

  let activePort = requestedPort
  let listening = false
  const listenResult = await new Promise<{ ok: true } | { ok: false; error: string }>((resolve) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.removeListener('listening', onListening)
      const message = error.code === 'EADDRINUSE'
        ? `回环端口 ${requestedPort} 已被占用，请在「设置 → 效率与连接 → 高级自动化与外部集成」更换端口后重试。`
        : `回环服务启动失败：${error.message}`
      resolve({ ok: false, error: message })
    }
    const onListening = () => {
      server.removeListener('error', onError)
      const address = server.address()
      if (address && typeof address === 'object') activePort = address.port
      listening = true
      resolve({ ok: true })
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(requestedPort, host)
  })

  if (!listenResult.ok) {
    try {
      server.close()
    } catch {
      // ignore
    }
    return {
      ok: false,
      host,
      port: requestedPort,
      url: `http://${host}:${requestedPort}`,
      error: listenResult.error,
      close: async () => {},
    }
  }

  return {
    ok: true,
    host,
    port: activePort,
    url: `http://${host}:${activePort}`,
    close: async () => {
      if (!listening) return
      listening = false
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
