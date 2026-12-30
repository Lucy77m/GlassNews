import { describe, expect, it } from 'vitest'
import { buildAgentClientConfig } from '../../electron/ipc/agent-client-config'

const token = 'a'.repeat(64)
const url = 'http://127.0.0.1:18421/mcp'
const headers = { Authorization: `Bearer ${token}` }

describe('R44 copied agent client configs', () => {
  it('never relies on a glassnews command that installers do not provide', () => {
    for (const kind of ['claude-desktop', 'cursor', 'codex', 'openclaw'] as const) {
      const text = buildAgentClientConfig(kind, 18421, token)
      expect(text).toContain(url)
      expect(text).toContain(token)
      expect(text).not.toMatch(/command"?\s*[:=]\s*"glassnews"/)
    }
  })

  it('writes the Streamable HTTP form Codex accepts', () => {
    expect(buildAgentClientConfig('codex', 18421, token))
      .toBe(`[mcp_servers.glassnews]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }\n`)
  })

  it('nests OpenClaw under mcp.servers without mixing command and url', () => {
    expect(JSON.parse(buildAgentClientConfig('openclaw', 18421, token)))
      .toEqual({ mcp: { servers: { glassnews: { url, transport: 'streamable-http', headers } } } })
  })

  it('keeps spaces out of the Claude Desktop args and passes the token through env', () => {
    const { glassnews } = JSON.parse(buildAgentClientConfig('claude-desktop', 18421, token)).mcpServers
    expect(glassnews.args.every((arg: string) => !arg.includes(' '))).toBe(true)
    expect(glassnews.args).toContain('Authorization:${AUTH_HEADER}')
    expect(glassnews.env).toEqual({ AUTH_HEADER: `Bearer ${token}` })
    expect(JSON.parse(buildAgentClientConfig('cursor', 18421, token)).mcpServers.glassnews).toEqual({ url, headers })
  })
})
