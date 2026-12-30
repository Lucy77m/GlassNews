import type { AgentClientKind } from '../../src/contracts/agent'

/**
 * 各客户端都连本机 HTTP 端点。安装包不会把 `glassnews` 命令放进 PATH，
 * Linux 上同名命令还是桌面程序本身，所以这里不能写 `command: glassnews`。
 */
export function buildAgentClientConfig(kind: AgentClientKind, port: number, token: string): string {
  const url = `http://127.0.0.1:${port}/mcp`
  const authorization = `Bearer ${token}`
  if (kind === 'codex') {
    return `[mcp_servers.glassnews]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }\n`
  }
  if (kind === 'openclaw') {
    return JSON.stringify({
      mcp: { servers: { glassnews: { url, transport: 'streamable-http', headers: { Authorization: authorization } } } },
    }, null, 2)
  }
  // Claude Desktop 只支持 stdio，经 mcp-remote 转接。Windows 版会截断带空格的参数，令牌改走环境变量。
  const server = kind === 'claude-desktop'
    ? {
        command: 'npx',
        args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${AUTH_HEADER}'],
        env: { AUTH_HEADER: authorization },
      }
    : { url, headers: { Authorization: authorization } }
  return JSON.stringify({ mcpServers: { glassnews: server } }, null, 2)
}
