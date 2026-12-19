import { newsTools } from './registry/news.ts'
import { monitoringTools } from './registry/monitoring.ts'
import { workspaceTools } from './registry/workspace.ts'
import { publishingTools } from './registry/publishing.ts'
import { MCP_RESOURCE_DEFINITIONS, MCP_PROMPT_DEFINITIONS } from './registry/context.ts'

export { MCP_RESOURCE_DEFINITIONS, MCP_PROMPT_DEFINITIONS }

export type McpAccessLevel = 'read' | 'write' | 'webhook' | 'ai'

export interface McpToolDefinition {
  name: string
  title: string
  description: string
  access: McpAccessLevel
  cli?: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties: boolean
  }
}

export interface McpResourceDefinition {
  uri: string
  name: string
  title: string
  description: string
  mimeType: string
}

export interface McpPromptArgumentDefinition {
  name: string
  description: string
  required?: boolean
}

export interface McpPromptDefinition {
  name: string
  title: string
  description: string
  arguments: McpPromptArgumentDefinition[]
}

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  ...newsTools,
  ...monitoringTools,
  ...workspaceTools,
  ...publishingTools,
]

export const MCP_TOOL_MAP: ReadonlyMap<string, McpToolDefinition> = new Map(
  MCP_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]),
)

export const MCP_RESOURCE_MAP: ReadonlyMap<string, McpResourceDefinition> = new Map(
  MCP_RESOURCE_DEFINITIONS.map((resource) => [resource.uri, resource]),
)

export const MCP_PROMPT_MAP: ReadonlyMap<string, McpPromptDefinition> = new Map(
  MCP_PROMPT_DEFINITIONS.map((prompt) => [prompt.name, prompt]),
)

export function getMcpToolDefinition(name: string): McpToolDefinition | undefined {
  return MCP_TOOL_MAP.get(name)
}

export function getMcpPromptDefinition(name: string): McpPromptDefinition | undefined {
  return MCP_PROMPT_MAP.get(name)
}

export function listMcpToolsByAccess(access: McpAccessLevel): McpToolDefinition[] {
  return MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === access)
}
