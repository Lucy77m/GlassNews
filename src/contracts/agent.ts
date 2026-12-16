export const DEFAULT_AGENT_PORT = 18421
export const AGENT_TOKEN_CREDENTIAL_KEY = 'local-agent-token'
export const AGENT_MCP_SERVER_NAME = 'glassnews'
export const AGENT_MCP_SERVER_VERSION = '0.1.1'

export interface AgentApiSettings {
  /** 是否启用桌面端本机回环 Agent/MCP 端点（默认关闭）。 */
  enabled?: boolean
  /** 仅允许绑定 127.0.0.1 的回环端口。 */
  port?: number
  /** 是否允许 Agent 调用工作台写工具（默认关闭）。 */
  allowWrites?: boolean
  /** 是否允许 Agent 触发已配置的 BYOK/Ollama AI 工具（默认关闭）。 */
  allowAiExecution?: boolean
  /** 是否允许 Agent 向已配置且启用的 Webhook 渠道推送摘要（默认关闭，对外发消息）。 */
  allowWebhookPush?: boolean
}

export interface AgentApiStatus {
  enabled: boolean
  running: boolean
  port: number
  url: string
  tokenConfigured: boolean
  maskedToken?: string
  allowWrites: boolean
  allowAiExecution: boolean
  allowWebhookPush: boolean
  error?: string
}

export type AgentClientKind = 'claude-desktop' | 'cursor' | 'codex' | 'openclaw'
