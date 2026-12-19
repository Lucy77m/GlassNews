import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { noteMainProcessUncaughtFault } from './stability/crash-guard'

export type LogLevel = 'info' | 'warn' | 'error'

export interface MainLogger {
  readonly logFilePath: string
  readonly logsDir: string
  info(message: string, meta?: unknown): void
  warn(message: string, meta?: unknown): void
  error(message: string, meta?: unknown): void
}

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024 // 2 MiB
const DEFAULT_MAX_BACKUPS = 2

export function redactSensitiveText(input: string): string {
  return input
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}\b/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, 'sk-[REDACTED]')
    .replace(/\b(ghp_[A-Za-z0-9]{8,})\b/g, 'ghp_[REDACTED]')
    .replace(/\b(github_pat_[A-Za-z0-9_]{8,})\b/g, 'github_pat_[REDACTED]')
    .replace(/\b(glpat-[A-Za-z0-9_-]{8,})\b/g, 'glpat-[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z_-]{20,})\b/g, 'AIza[REDACTED]')
    .replace(
      /(["']?(?:set-cookie|cookie)["']?\s*[:=]\s*["']?)([^\r\n"'}]+)/gi,
      '$1[REDACTED]',
    )
    .replace(
      /(["']?(?:api[_-]?key|authorization|x-api-key|x-goog-api-key|secret|token|password)["']?\s*[:=]\s*["']?)([^\s"',}\]]{6,})/gi,
      '$1[REDACTED]',
    )
}

function serializeMeta(meta: unknown): string {
  if (meta === undefined) return ''
  if (meta instanceof Error) {
    return ` ${meta.stack || meta.message}`
  }
  if (typeof meta === 'string') {
    return ` ${meta}`
  }
  try {
    return ` ${JSON.stringify(meta)}`
  } catch {
    return ` ${String(meta)}`
  }
}

export function rotateLogFileIfNeeded(
  filePath: string,
  maxBytes = DEFAULT_MAX_BYTES,
  maxBackups = DEFAULT_MAX_BACKUPS,
): void {
  try {
    if (!existsSync(filePath)) return
    const size = statSync(filePath).size
    if (size < maxBytes) return

    for (let i = maxBackups; i >= 1; i -= 1) {
      const older = `${filePath}.${i}`
      if (i === maxBackups && existsSync(older)) {
        rmSync(older, { force: true })
      }
      const prev = i === 1 ? filePath : `${filePath}.${i - 1}`
      if (existsSync(prev)) {
        renameSync(prev, older)
      }
    }
  } catch {
    // Never crash the app due to log rotation errors
  }
}

export function createFileLogger(options: {
  logFilePath: string
  maxBytes?: number
  maxBackups?: number
}): MainLogger {
  const { logFilePath, maxBytes = DEFAULT_MAX_BYTES, maxBackups = DEFAULT_MAX_BACKUPS } = options
  const logsDir = dirname(logFilePath)

  const write = (level: LogLevel, message: string, meta?: unknown) => {
    try {
      mkdirSync(logsDir, { recursive: true })
      rotateLogFileIfNeeded(logFilePath, maxBytes, maxBackups)
      const ts = new Date().toISOString()
      const line = redactSensitiveText(`[${ts}] [${level.toUpperCase()}] ${message}${serializeMeta(meta)}`)
      appendFileSync(logFilePath, `${line}\n`, 'utf8')
    } catch (error) {
      try {
        console.error('GlassNews file logger write failed', error instanceof Error ? error.message : String(error))
      } catch {
        // Never crash the app due to log rotation or console failures
      }
    }
  }

  return {
    logFilePath,
    logsDir,
    info(message, meta) {
      write('info', message, meta)
    },
    warn(message, meta) {
      write('warn', message, meta)
    },
    error(message, meta) {
      write('error', message, meta)
    },
  }
}

let activeLogger: MainLogger | null = null
let globalHandlersAttached = false

export function getLogsDir(): string {
  return join(app.getPath('userData'), 'logs')
}

/** L-01：未捕获异常既写日志，也计入主进程崩溃断路器并写入 stability_events。 */
export function handleMainProcessUncaughtException(error: unknown): void {
  try {
    activeLogger?.error('uncaughtException', error)
  } catch {
    // Logging failures must never mask or recurse the original exception.
  }
  try {
    noteMainProcessUncaughtFault()
  } catch {
    // Stability accounting is best-effort and must not crash the process again.
  }
}

export function initMainLogger(): MainLogger {
  if (!activeLogger) {
    const logsDir = getLogsDir()
    activeLogger = createFileLogger({
      logFilePath: join(logsDir, 'main.log'),
    })
  }
  if (!globalHandlersAttached) {
    globalHandlersAttached = true
    process.on('uncaughtException', (error) => {
      handleMainProcessUncaughtException(error)
    })
    process.on('unhandledRejection', (reason) => {
      activeLogger?.error('unhandledRejection', reason)
    })
  }
  return activeLogger
}

export function getMainLogger(): MainLogger {
  return activeLogger ?? initMainLogger()
}
