import { randomUUID } from 'node:crypto'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { SmtpSendRequest, SmtpSendResult, SmtpSettings } from '../../src/contracts/r21'
import { checkSafeSelfHostedUrl, isLoopbackHost } from '../../src/core/url-safety'
import { assertResolvedPublicHost } from './dns-guard'

export interface SmtpSocket {
  write(data: string): void
  readLine(): Promise<string>
  upgradeTls?(host: string): Promise<SmtpSocket>
  close(): void
}

export interface SmtpSocketFactoryOptions {
  host: string
  port: number
  secure: boolean
  rejectUnauthorized: true
}

export type SmtpSocketFactory = (options: SmtpSocketFactoryOptions) => Promise<SmtpSocket>

export interface SmtpConfig extends SmtpSettings {
  password: string
  quietHours?: { enabled: boolean; start: string; end: string }
  rateLimitMs?: number
}

export interface SmtpSendDeps {
  socketFactory?: SmtpSocketFactory
  now?: Date
  lastSentAt?: number
}

export class SmtpProtocolError extends Error {
  readonly code: number
  constructor(message: string, code: number) {
    super(message)
    this.name = 'SmtpProtocolError'
    this.code = code
  }
}

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const CONNECT_TIMEOUT_MS = 10_000
const EMAIL_RE = /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\]+$/

function wrapLineSocket(socket: Socket | TLSSocket): SmtpSocket {
  let buffer = ''
  const lines: string[] = []
  const waiters: Array<(line: string) => void> = []
  const flush = () => {
    while (waiters.length > 0 && lines.length > 0) {
      const resolve = waiters.shift()!
      resolve(lines.shift()!)
    }
  }
  socket.setEncoding('utf8')
  socket.on('data', (chunk: string) => {
    buffer += chunk
    let idx = buffer.indexOf('\n')
    while (idx >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, '')
      buffer = buffer.slice(idx + 1)
      lines.push(line)
      idx = buffer.indexOf('\n')
    }
    flush()
  })
  socket.on('close', () => {
    // 关闭后不阻塞读取（由上层超时/错误兜底）
  })
  return {
    write: (data) => {
      socket.write(data)
    },
    readLine: () =>
      new Promise<string>((resolve, reject) => {
        if (lines.length > 0) {
          resolve(lines.shift()!)
          return
        }
        const timer = setTimeout(() => reject(new Error('SMTP 响应超时')), DEFAULT_TIMEOUT_MS)
        waiters.push((line) => {
          clearTimeout(timer)
          resolve(line)
        })
      }),
    upgradeTls: (host: string) =>
      new Promise<SmtpSocket>((resolve, reject) => {
        const tlsSocket = tlsConnect(
          { socket, servername: host, rejectUnauthorized: true, minVersion: 'TLSv1.2' },
          () => resolve(wrapLineSocket(tlsSocket)),
        )
        tlsSocket.once('error', reject)
      }),
    close: () => {
      try {
        socket.destroy()
      } catch {
        // ignore
      }
    },
  }
}

function validateSmtpHost(rawHost: string): string | null {
  const host = String(rawHost ?? '').trim()
  if (!host) return 'SMTP 服务器地址不能为空'
  if (/[\/?#@\s]/.test(host)) return 'SMTP 服务器地址格式无效'
  const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  const check = checkSafeSelfHostedUrl(`https://${urlHost}`)
  if (!check.ok) return `SMTP 服务器地址不被允许：${check.error}`
  const parsedHost = check.url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const expectedHost = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (parsedHost !== expectedHost || check.url.pathname !== '/' || check.url.search || check.url.hash) {
    return 'SMTP 服务器地址格式无效'
  }
  return null
}

const defaultSocketFactory: SmtpSocketFactory = async (options) => {
  try {
    await assertResolvedPublicHost(options.host, {
      route: 'direct',
      allowLoopback: isLoopbackHost(options.host),
    })
  } catch (error) {
    throw error instanceof Error ? error : new Error('SMTP 服务器地址不被允许')
  }
  if (options.secure) {
    return await new Promise<SmtpSocket>((resolve, reject) => {
      const socket = tlsConnect(
        { host: options.host, port: options.port, servername: options.host, rejectUnauthorized: true, minVersion: 'TLSv1.2', timeout: CONNECT_TIMEOUT_MS },
        () => resolve(wrapLineSocket(socket)),
      )
      socket.once('timeout', () => {
        socket.destroy()
        reject(new Error('SMTP 连接超时'))
      })
      socket.once('error', reject)
    })
  }
  return await new Promise<SmtpSocket>((resolve, reject) => {
    const socket = netConnect({ host: options.host, port: options.port, timeout: CONNECT_TIMEOUT_MS }, () => resolve(wrapLineSocket(socket)))
    socket.once('timeout', () => {
      socket.destroy()
      reject(new Error('SMTP 连接超时'))
    })
    socket.once('error', reject)
  })
}

function hasCrlf(value: string): boolean {
  return /[\r\n]/.test(value)
}

function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
}

function encodeBodyBase64(text: string): string {
  const b64 = Buffer.from(text, 'utf8').toString('base64')
  const chunks: string[] = []
  for (let i = 0; i < b64.length; i += 76) chunks.push(b64.slice(i, i + 76))
  return chunks.join('\r\n')
}

function localClock(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function isWithinQuietHours(
  now: Date,
  quiet: { enabled?: boolean; start?: string; end?: string } | undefined,
): boolean {
  if (!quiet?.enabled) return false
  const start = quiet.start || '22:00'
  const end = quiet.end || '08:00'
  const current = localClock(now)
  if (start === end) return false
  if (start < end) return current >= start && current < end
  return current >= start || current < end
}

function buildMimeMessage(config: SmtpConfig, message: SmtpSendRequest, recipients: string[], now: Date): {
  raw: string
  messageId: string
} {
  const messageId = `<${randomUUID()}@glassnews.local>`
  const subject = `${config.subjectPrefix ? `${config.subjectPrefix} ` : ''}${message.subject}`.trim()
  const headers = [
    `From: ${config.from}`,
    `To: ${recipients.join(', ')}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
  ]
  let body: string
  if (message.html) {
    const boundary = `gn-${randomUUID().replace(/-/g, '')}`
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`)
    body = [
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      encodeBodyBase64(message.text),
      `--${boundary}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      encodeBodyBase64(message.html),
      `--${boundary}--`,
    ].join('\r\n')
  } else {
    headers.push('Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64')
    body = encodeBodyBase64(message.text)
  }
  return { raw: `${headers.join('\r\n')}\r\n\r\n${body}\r\n`, messageId }
}

async function readSmtpReply(socket: SmtpSocket): Promise<{ code: number; text: string }> {
  const lines: string[] = []
  for (let i = 0; i < 50; i += 1) {
    const line = await socket.readLine()
    lines.push(line)
    const match = line.match(/^(\d{3})([ -]?)(.*)$/)
    if (!match) throw new SmtpProtocolError(`SMTP 响应格式无效：${line.slice(0, 80)}`, 0)
    if (match[2] === ' ') return { code: Number(match[1]), text: lines.join('\n') }
    if (match[2] === '') {
      // 无分隔符：视为单行响应（部分测试服务器）
      return { code: Number(match[1]), text: lines.join('\n') }
    }
  }
  throw new SmtpProtocolError('SMTP 多行响应过长', 0)
}

async function expectReply(socket: SmtpSocket, allowed: number[], action: string): Promise<{ code: number; text: string }> {
  const reply = await readSmtpReply(socket)
  if (!allowed.includes(reply.code)) {
    throw new SmtpProtocolError(`${action} 失败（SMTP ${reply.code}）`, reply.code)
  }
  return reply
}

async function sendCommand(
  socket: SmtpSocket,
  line: string,
  allowed: number[],
  action: string,
): Promise<{ code: number; text: string }> {
  socket.write(`${line}\r\n`)
  return expectReply(socket, allowed, action)
}

/**
 * R21 纯 TypeScript SMTP 客户端：
 * - 强制 SMTPS 465 或 STARTTLS 587，`rejectUnauthorized: true`；
 * - `AUTH PLAIN`（失败回退 `AUTH LOGIN`）；
 * - RFC 2047 UTF-8 主题、`multipart/alternative`；
 * - 头字段严禁 `\r`/`\n`（防 CRLF 注入）、单封 ≤ 2 MB、静默时段与速率限制。
 */
export async function sendSmtpMail(
  config: SmtpConfig,
  message: SmtpSendRequest,
  deps: SmtpSendDeps = {},
): Promise<SmtpSendResult> {
  if (!config.enabled) return { ok: false, skippedReason: 'disabled' }
  const now = deps.now ?? new Date()
  if (!config.host || !config.from || !config.password) {
    return { ok: false, skippedReason: 'missing_config', error: 'SMTP 配置不完整' }
  }
  if (hasCrlf(config.host) || hasCrlf(config.from) || hasCrlf(config.username) || hasCrlf(config.password) || hasCrlf(config.subjectPrefix ?? '')) {
    return { ok: false, skippedReason: 'invalid_header', error: 'SMTP 配置包含非法换行字符' }
  }
  const hostError = validateSmtpHost(config.host)
  if (hostError) {
    return { ok: false, error: hostError }
  }
  if (typeof message.subject !== 'string' || !message.subject.trim() || hasCrlf(message.subject)) {
    return { ok: false, skippedReason: 'invalid_header', error: '邮件主题不能为空且不得包含换行字符' }
  }
  const recipients = Array.from(
    new Set([...(config.to ?? []), ...(message.to ?? [])].map((r) => String(r ?? '').trim()).filter(Boolean)),
  )
  if (recipients.length === 0) return { ok: false, skippedReason: 'missing_config', error: '缺少收件人' }
  for (const recipient of recipients) {
    if (hasCrlf(recipient) || !EMAIL_RE.test(recipient)) {
      return { ok: false, skippedReason: 'invalid_header', error: '收件人地址无效或包含非法字符' }
    }
  }
  if (!EMAIL_RE.test(config.from)) {
    return { ok: false, skippedReason: 'invalid_header', error: '发件人地址无效' }
  }
  if (isWithinQuietHours(now, config.quietHours)) {
    return { ok: false, skippedReason: 'quiet_hours' }
  }
  const rateLimitMs = config.rateLimitMs ?? 60_000
  if (typeof deps.lastSentAt === 'number' && deps.lastSentAt > 0 && now.getTime() - deps.lastSentAt < rateLimitMs) {
    return { ok: false, skippedReason: 'rate_limited' }
  }

  const text = String(message.text ?? '')
  const html = message.html ? String(message.html) : undefined
  const { raw, messageId } = buildMimeMessage(config, { ...message, text, ...(html ? { html } : {}) }, recipients, now)
  if (Buffer.byteLength(raw, 'utf8') > MAX_MESSAGE_BYTES) {
    return { ok: false, skippedReason: 'too_large', error: '单封邮件体积超过 2 MB 上限' }
  }

  const factory = deps.socketFactory ?? defaultSocketFactory
  let socket: SmtpSocket | null = null
  try {
    socket = await factory({
      host: config.host,
      port: config.port,
      secure: config.security === 'tls',
      rejectUnauthorized: true,
    })
    await expectReply(socket, [220], '连接问候')
    await sendCommand(socket, 'EHLO glassnews.local', [250], 'EHLO')
    if (config.security === 'starttls') {
      await sendCommand(socket, 'STARTTLS', [220], 'STARTTLS')
      if (!socket.upgradeTls) throw new Error('当前 SMTP 传输不支持 STARTTLS 升级')
      socket = await socket.upgradeTls(config.host)
      await sendCommand(socket, 'EHLO glassnews.local', [250], 'STARTTLS 后 EHLO')
    }
    if (config.username) {
      const plain = Buffer.from(`\u0000${config.username}\u0000${config.password}`, 'utf8').toString('base64')
      socket.write(`AUTH PLAIN ${plain}\r\n`)
      let reply = await readSmtpReply(socket)
      if (reply.code === 334) {
        socket.write(`${plain}\r\n`)
        reply = await readSmtpReply(socket)
      }
      if (reply.code === 504 || reply.code === 500 || reply.code === 502) {
        await sendCommand(socket, 'AUTH LOGIN', [334], 'AUTH LOGIN')
        await sendCommand(socket, Buffer.from(config.username, 'utf8').toString('base64'), [334], 'AUTH LOGIN 用户名')
        await sendCommand(socket, Buffer.from(config.password, 'utf8').toString('base64'), [235], 'AUTH LOGIN 密码')
      } else if (reply.code !== 235) {
        throw new SmtpProtocolError(`SMTP 认证失败（SMTP ${reply.code}）`, reply.code)
      }
    }
    await sendCommand(socket, `MAIL FROM:<${config.from}>`, [250], 'MAIL FROM')
    for (const recipient of recipients) {
      await sendCommand(socket, `RCPT TO:<${recipient}>`, [250, 251], 'RCPT TO')
    }
    await sendCommand(socket, 'DATA', [354], 'DATA')
    const normalized = raw.replace(/\r?\n/g, '\r\n')
    const stuffed = normalized
      .split('\r\n')
      .map((line) => (line.startsWith('.') ? `.${line}` : line))
      .join('\r\n')
    socket.write(`${stuffed}\r\n.\r\n`)
    await expectReply(socket, [250], 'DATA 提交')
    try {
      await sendCommand(socket, 'QUIT', [221], 'QUIT')
    } catch {
      // QUIT 失败不影响已受理的邮件
    }
    return { ok: true, accepted: recipients, messageId }
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error)
    return { ok: false, error: messageText }
  } finally {
    try {
      socket?.close()
    } catch {
      // ignore
    }
  }
}
