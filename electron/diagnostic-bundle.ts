import { homedir } from 'node:os'
import { redactSensitivePayload, redactSensitiveText } from './mcp/redaction'

/**
 * R23 脱敏诊断包：把运行环境、存储后端、光学探针、设置摘要与 SQLite 体检结果
 * 汇总为 JSON 与 Markdown 两种形式，强制经 redaction.ts 全量脱敏并抹去用户私密路径。
 * 本模块零 Electron 依赖，便于纯 Node 单测。
 */

export interface DiagnosticBundleSettingsSummary {
  language?: string
  paperTheme?: string
  networkMode?: string
  motion?: string
  fontScale?: number
  density?: string
  autoBackup?: { enabled: boolean; cadence: string }
}

export interface DiagnosticBundleInput {
  appVersion: string
  platform: string
  electronVersion?: string
  chromeVersion?: string
  safeStorageAvailable?: boolean
  storageBackend?: string
  glassProbe?: unknown
  settings?: DiagnosticBundleSettingsSummary
  dbReport?: unknown
  logLines?: string[]
  generatedAt?: string
}

export interface DiagnosticBundle {
  json: string
  markdown: string
  payload: Record<string, unknown>
}

/** 将本机用户主目录与常见 Windows 用户路径抹平为 `<user>`，防止私密路径泄露。 */
export function sanitizeUserPaths(input: string): string {
  let out = String(input ?? '')
  const home = (() => {
    try {
      return homedir()
    } catch {
      return ''
    }
  })()
  if (home) {
    out = out.split(home).join('<user>')
    out = out.split(home.replace(/\\/g, '/')).join('<user>')
  }
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, '<user>')
  out = out.replace(/[A-Za-z]:\/Users\/[^/\s"']+/g, '<user>')
  out = out.replace(/\/home\/[^/\s"']+/g, '<user>')
  out = out.replace(/\/Users\/[^/\s"']+/g, '<user>')
  return out
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** 构造脱敏诊断包（JSON + Markdown）。所有字符串都经过密钥脱敏与路径抹平。 */
export function buildDiagnosticBundle(input: DiagnosticBundleInput): DiagnosticBundle {
  const generatedAt = input.generatedAt ?? new Date().toISOString()
  const raw: Record<string, unknown> = {
    app: 'GlassNews',
    version: input.appVersion,
    license: 'MIT',
    generatedAt,
    environment: {
      platform: input.platform,
      electron: input.electronVersion ?? 'unknown',
      chrome: input.chromeVersion ?? 'unknown',
      storageBackend: input.storageBackend ?? 'unknown',
      safeStorageAvailable: input.safeStorageAvailable === true,
    },
    glassProbe: input.glassProbe ?? 'unavailable',
    settings: input.settings ?? {},
    database: input.dbReport ?? null,
    logs: Array.isArray(input.logLines) ? input.logLines.slice(-200) : [],
  }

  // 1) 结构化脱敏：剥离 token / secret / password / cookie / webhook / apiKey 等敏感键值
  const redacted = redactSensitivePayload(raw) as Record<string, unknown>
  // 2) 文本脱敏 + 路径抹平
  const json = sanitizeUserPaths(redactSensitiveText(JSON.stringify(redacted, null, 2)))

  const env = toRecord(redacted.environment)
  const settings = toRecord(redacted.settings)
  const database = toRecord(redacted.database)
  const lines: string[] = []
  lines.push('# GlassNews 脱敏诊断包')
  lines.push('')
  lines.push(`- 应用版本：${String(redacted.version ?? '')}`)
  lines.push(`- 生成时间：${generatedAt}`)
  lines.push(`- 平台：${String(env.platform ?? '')}`)
  lines.push(`- Electron：${String(env.electron ?? '')}`)
  lines.push(`- Chrome：${String(env.chrome ?? '')}`)
  lines.push(`- 存储后端：${String(env.storageBackend ?? '')}`)
  lines.push(`- 系统钥匙串加密：${env.safeStorageAvailable === true ? '可用' : '不可用'}`)
  lines.push('')
  lines.push('## 设置摘要')
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) continue
    lines.push(`- ${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
  }
  lines.push('')
  lines.push('## SQLite 体检')
  if (Object.keys(database).length === 0) {
    lines.push('- 无数据库信息（可能尚未初始化）')
  } else {
    const schemaVersion = database.schemaVersion ?? 'unknown'
    lines.push(`- Schema 版本：${String(schemaVersion)}`)
    if (database.integrity !== undefined) lines.push(`- 完整性校验：${String(database.integrity)}`)
    if (database.pageCount !== undefined) lines.push(`- 页数：${String(database.pageCount)}`)
    const tables = Array.isArray(database.tables) ? database.tables : []
    if (tables.length > 0) {
      lines.push('- 主要表行数：')
      for (const raw of tables.slice(0, 30)) {
        const t = toRecord(raw)
        lines.push(`  - ${String(t.name ?? '')}: ${String(t.rows ?? 0)}`)
      }
    }
  }
  lines.push('')
  lines.push('## 光学探针')
  lines.push('```json')
  lines.push(sanitizeUserPaths(redactSensitiveText(JSON.stringify(redacted.glassProbe ?? 'unavailable', null, 2))))
  lines.push('```')
  const markdown = lines.join('\n')

  return { json, markdown, payload: redacted }
}
