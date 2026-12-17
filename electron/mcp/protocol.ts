import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { AGENT_MCP_SERVER_NAME, AGENT_MCP_SERVER_VERSION } from '../../src/contracts/agent'
import type { GlassNewsCoreService } from './core-service'
import { MCP_PROMPT_DEFINITIONS, MCP_RESOURCE_DEFINITIONS, MCP_TOOL_DEFINITIONS } from './tools-registry'

export const MCP_PROTOCOL_VERSION = '2025-03-26'

export interface JsonRpcRequest {
  jsonrpc?: unknown
  id?: string | number | null
  method?: unknown
  params?: unknown
}

export interface JsonRpcErrorObject {
  code: number
  message: string
  data?: unknown
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: JsonRpcErrorObject
}

export interface McpProtocolOptions {
  core: Pick<GlassNewsCoreService, 'callTool' | 'readResource'> & Partial<Pick<GlassNewsCoreService, 'getPrompt'>>
  serverName?: string
  serverVersion?: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function errorResponse(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function requestIdOf(raw: unknown): string | number | null {
  if (!raw || typeof raw !== 'object') return null
  const id = (raw as JsonRpcRequest).id
  return typeof id === 'string' || typeof id === 'number' ? id : null
}

export function createMcpProtocolHandler(options: McpProtocolOptions) {
  const serverName = options.serverName ?? AGENT_MCP_SERVER_NAME
  const serverVersion = options.serverVersion ?? AGENT_MCP_SERVER_VERSION

  async function handleOne(input: unknown): Promise<JsonRpcResponse | null> {
    const id = requestIdOf(input)
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return errorResponse(id, -32600, 'Invalid Request')
    }
    const request = input as JsonRpcRequest
    if (request.jsonrpc !== '2.0' || typeof request.method !== 'string' || !request.method) {
      return errorResponse(id, -32600, 'Invalid Request')
    }
    const hasId = typeof request.id === 'string' || typeof request.id === 'number'
    const notification = !hasId
    const params = asRecord(request.params)
    const respond = (result: unknown): JsonRpcResponse | null => (notification ? null : { jsonrpc: '2.0', id, result })

    switch (request.method) {
      case 'initialize':
        return respond({
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: { name: serverName, version: serverVersion },
          instructions: 'GlassNews 本地零 Key 新闻情报服务：只读工具无需任何 API Key；写操作与 AI 工具受桌面端设置门控并需用户确认。',
        })
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null
      case 'ping':
        return respond({})
      case 'tools/list':
        return respond({
          tools: MCP_TOOL_DEFINITIONS.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: {
              readOnlyHint: tool.access === 'read',
              destructiveHint: tool.access === 'write' || tool.access === 'webhook',
              openWorldHint:
                tool.access === 'ai' ||
                tool.access === 'webhook' ||
                tool.name === 'translate_text' ||
                tool.name === 'get_article_comments' ||
                tool.name === 'get_topic_discussions',
              'glassnews/access': tool.access,
            },
          })),
        })
      case 'resources/list':
        return respond({
          resources: MCP_RESOURCE_DEFINITIONS.map((resource) => ({
            uri: resource.uri,
            name: resource.name,
            title: resource.title,
            description: resource.description,
            mimeType: resource.mimeType,
          })),
        })
      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : ''
        if (!uri) return notification ? null : errorResponse(id, -32602, 'Invalid params: uri is required')
        const envelope = await options.core.readResource(uri)
        return respond({
          contents: [{
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(envelope),
          }],
        })
      }
      case 'prompts/list':
        return respond({
          prompts: MCP_PROMPT_DEFINITIONS.map((prompt) => ({
            name: prompt.name,
            title: prompt.title,
            description: prompt.description,
            arguments: prompt.arguments,
          })),
        })
      case 'prompts/get': {
        const name = typeof params.name === 'string' ? params.name : ''
        if (!name) return notification ? null : errorResponse(id, -32602, 'Invalid params: prompt name is required')
        if (!options.core.getPrompt) {
          return notification ? null : errorResponse(id, -32601, 'Prompts not supported by core service')
        }
        const args = params.arguments === undefined ? {} : params.arguments
        const envelope = await options.core.getPrompt(name, args)
        if (!envelope.ok) {
          return notification ? null : errorResponse(id, -32602, envelope.error.message)
        }
        return respond(envelope.data)
      }
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : ''
        if (!name) return notification ? null : errorResponse(id, -32602, 'Invalid params: tool name is required')
        const args = params.arguments === undefined ? {} : params.arguments
        const pendingEnvelope = options.core.callTool(name, args)
        if (notification) {
          await pendingEnvelope
          return null
        }
        const envelope = await pendingEnvelope
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(envelope) }],
            structuredContent: envelope,
            isError: !envelope.ok,
          },
        }
      }
      default:
        if (notification) return null
        return errorResponse(id, -32601, `Method not found: ${request.method}`)
    }
  }

  /** 处理单条或批量 JSON-RPC 负载；通知（无 id）返回 null 且不输出。 */
  async function handlePayload(payload: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(payload)) {
      if (payload.length === 0) return errorResponse(null, -32600, 'Invalid Request')
      const responses: JsonRpcResponse[] = []
      const handleEntry = async (index: number): Promise<void> => {
        if (index >= payload.length) return
        const response = await handleOne(payload[index])
        if (response) responses.push(response)
        await handleEntry(index + 1)
      }
      await handleEntry(0)
      return responses.length > 0 ? responses : null
    }
    return handleOne(payload)
  }

  return { handleRequest: handleOne, handlePayload }
}

export function parseJsonRpcLine(line: string): { ok: true; value: unknown } | { ok: false; response: JsonRpcResponse } {
  try {
    return { ok: true, value: JSON.parse(line) }
  } catch {
    return { ok: false, response: errorResponse(null, -32700, 'Parse error') }
  }
}

/** Stdio MCP 传输：逐行读取 JSON-RPC 请求并逐行写回响应（通知不输出）。 */
export async function serveMcpStdio(
  core: Pick<GlassNewsCoreService, 'callTool' | 'readResource'> & Partial<Pick<GlassNewsCoreService, 'getPrompt'>>,
  streams: { input?: Readable; output?: Writable } = {},
): Promise<void> {
  const input = streams.input ?? process.stdin
  const output = streams.output ?? process.stdout
  const handler = createMcpProtocolHandler({ core })
  const rl = createInterface({ input, crlfDelay: Infinity })
  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parsed = parseJsonRpcLine(trimmed)
    if (!parsed.ok) {
      output.write(`${JSON.stringify(parsed.response)}\n`)
      continue
    }
    const response = await handler.handlePayload(parsed.value)
    if (response !== null) output.write(`${JSON.stringify(response)}\n`)
  }
}
