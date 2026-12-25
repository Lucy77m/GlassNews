import { createHmac } from 'node:crypto'
import type {
  WebhookChannelMeta,
  WebhookDigest,
  WebhookSecretPayload,
} from '../../src/contracts/automation'
import { buildTopicDeepLink } from '../deep-link-format'

export interface WebhookFormatOptions {
  /** R23：是否附带 `glassnews://topic/<id>` 回跳链（默认 true）。 */
  includeDeepLink?: boolean
}

export const GLASSNEWS_WEBHOOK_VERSION = '0.1.2'

export interface WebhookRequest {
  url: string
  method: 'POST'
  headers: Record<string, string>
  body: string
  contentType: string
}

function truncateText(input: string, maxLength: number): string {
  const text = String(input ?? '')
  return text.length <= maxLength ? text : `${text.slice(0, Math.max(0, maxLength - 1))}…`
}

function truncateUtf8Bytes(input: string, maxBytes: number): string {
  const text = String(input ?? '')
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  let result = ''
  let bytes = 0
  for (const char of Array.from(text)) {
    const charBytes = Buffer.byteLength(char, 'utf8')
    if (bytes + charBytes > maxBytes - 3) break
    result += char
    bytes += charBytes
  }
  return `${result}…`
}

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeHttpUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    return parsed.toString()
  } catch {
    return undefined
  }
}

export function buildDigestMarkdown(
  digest: WebhookDigest,
  itemLimit = 12,
  options: WebhookFormatOptions = {},
): string {
  const lines: string[] = [`## ${digest.title}`]
  if (digest.summary) lines.push('', truncateText(digest.summary, 800))
  if (digest.markdownBody) lines.push('', truncateText(digest.markdownBody, 2400))
  const items = digest.items.slice(0, itemLimit)
  if (items.length > 0) {
    lines.push('')
    for (const item of items) {
      const url = safeHttpUrl(item.url)
      const title = truncateText(item.title.replace(/[\r\n]+/g, ' '), 160)
      const meta = [item.sourceLabel, typeof item.heatIndex === 'number' ? `热度 ${Math.round(item.heatIndex)}` : undefined]
        .filter(Boolean)
        .join(' · ')
      lines.push(`- ${url ? `[${title}](${url})` : title}${meta ? ` — ${meta}` : ''}`)
    }
  }
  const deepLink = options.includeDeepLink === false ? undefined : buildTopicDeepLink(digest.topicId)
  if (deepLink) lines.push('', `GlassNews 回跳：${deepLink}`)
  lines.push('', `— GlassNews ${GLASSNEWS_WEBHOOK_VERSION}`)
  return lines.join('\n')
}

function buildDigestHtml(
  digest: WebhookDigest,
  itemLimit = 10,
  options: WebhookFormatOptions = {},
): string {
  const parts: string[] = [`<b>${escapeHtml(digest.title)}</b>`]
  if (digest.summary) parts.push(escapeHtml(truncateText(digest.summary, 600)))
  if (digest.markdownBody) parts.push(escapeHtml(truncateText(digest.markdownBody, 1600)))
  for (const item of digest.items.slice(0, itemLimit)) {
    const url = safeHttpUrl(item.url)
    const title = escapeHtml(truncateText(item.title, 160))
    const source = item.sourceLabel ? ` <i>${escapeHtml(item.sourceLabel)}</i>` : ''
    parts.push(url ? `• <a href="${escapeHtml(url)}">${title}</a>${source}` : `• ${title}${source}`)
  }
  const deepLink = options.includeDeepLink === false ? undefined : buildTopicDeepLink(digest.topicId)
  if (deepLink) parts.push(`<a href="${escapeHtml(deepLink)}">GlassNews 回跳</a>`)
  parts.push(`<i>GlassNews ${GLASSNEWS_WEBHOOK_VERSION}</i>`)
  return parts.join('\n')
}

function applyAuthHeader(headers: Record<string, string>, authHeader?: string): void {
  const raw = authHeader?.trim()
  if (!raw) return
  const colon = raw.indexOf(':')
  if (colon > 0 && colon < 40 && /^[A-Za-z0-9-]+$/.test(raw.slice(0, colon).trim())) {
    headers[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim()
    return
  }
  headers.Authorization = raw
}

function feishuSign(timestampSeconds: string, secret: string): string {
  const stringToSign = `${timestampSeconds}\n${secret}`
  return createHmac('sha256', stringToSign).update('').digest('base64')
}

function dingtalkSign(timestampMs: string, secret: string): string {
  const stringToSign = `${timestampMs}\n${secret}`
  return encodeURIComponent(createHmac('sha256', secret).update(stringToSign).digest('base64'))
}

function telegramEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '')
  return /\/sendMessage$/i.test(trimmed) ? trimmed : `${trimmed}/sendMessage`
}

export function buildWebhookRequest(
  channel: WebhookChannelMeta,
  secret: WebhookSecretPayload,
  digest: WebhookDigest,
  now: Date = new Date(),
  options: WebhookFormatOptions = {},
): WebhookRequest {
  const headers: Record<string, string> = {}
  applyAuthHeader(headers, secret.authHeader)
  const markdown = buildDigestMarkdown(digest, 12, options)
  const timestampMs = String(now.getTime())
  const timestampSec = String(Math.floor(now.getTime() / 1000))
  const secretKey = secret.signingSecret?.trim()

  if (channel.type === 'feishu') {
    const body: Record<string, unknown> = {
      msg_type: 'interactive',
      card: {
        config: { wide_screen_mode: true },
        header: {
          template: 'blue',
          title: { tag: 'plain_text', content: truncateText(digest.title, 100) },
        },
        elements: [
          { tag: 'markdown', content: truncateText(markdown, 3500) },
        ],
      },
    }
    if (secretKey) {
      body.timestamp = timestampSec
      body.sign = feishuSign(timestampSec, secretKey)
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: secret.url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'dingtalk') {
    let url = secret.url
    if (secretKey) {
      const parsed = new URL(secret.url)
      parsed.searchParams.set('timestamp', timestampMs)
      parsed.searchParams.set('sign', dingtalkSign(timestampMs, secretKey))
      url = parsed.toString()
    }
    const body = {
      msgtype: 'markdown',
      markdown: {
        title: truncateText(digest.title, 80),
        text: truncateText(markdown, 3500),
      },
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'wecom') {
    const content = truncateUtf8Bytes(markdown, 4096)
    const body = { msgtype: 'markdown', markdown: { content } }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: secret.url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'telegram') {
    const body = {
      chat_id: channel.options?.telegramChatId?.trim() ?? '',
      text: truncateText(buildDigestHtml(digest, 10, options), 3900),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: telegramEndpoint(secret.url), method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'bark') {
    const firstUrl = safeHttpUrl(digest.items.find((item) => item.url)?.url)
    const body = {
      title: truncateText(digest.title, 120),
      body: truncateText(digest.summary || markdown, 1800),
      group: channel.options?.barkGroup?.trim() || 'GlassNews',
      level: channel.options?.barkLevel || 'active',
      ...(firstUrl ? { url: firstUrl } : {}),
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: secret.url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'ntfy') {
    const firstUrl = safeHttpUrl(digest.items.find((item) => item.url)?.url)
    headers.Title = encodeURIComponent(truncateText(digest.title, 120))
    headers.Priority = String(channel.options?.ntfyPriority ?? 3)
    headers.Tags = 'newspaper,glassnews'
    if (firstUrl) headers.Click = firstUrl
    headers['Content-Type'] = 'text/markdown; charset=utf-8'
    return {
      url: secret.url,
      method: 'POST',
      headers,
      body: truncateUtf8Bytes(markdown, 3800),
      contentType: 'text/markdown',
    }
  }

  if (channel.type === 'discord') {
    const description = truncateText(markdown, 3900)
    const body = {
      username: 'GlassNews',
      embeds: [
        {
          title: truncateText(digest.title, 250),
          description,
          color: 0xc99e61,
          footer: { text: `GlassNews ${GLASSNEWS_WEBHOOK_VERSION}` },
          timestamp: now.toISOString(),
        },
      ],
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: secret.url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  if (channel.type === 'slack') {
    const body = {
      text: truncateText(digest.title, 280),
      blocks: [
        {
          type: 'header',
          text: { type: 'plain_text', text: truncateText(digest.title, 140), emoji: false },
        },
        {
          type: 'section',
          text: { type: 'mrkdwn', text: truncateText(markdown, 2900) },
        },
      ],
    }
    headers['Content-Type'] = 'application/json; charset=utf-8'
    return { url: secret.url, method: 'POST', headers, body: JSON.stringify(body), contentType: 'application/json' }
  }

  // generic
  const body = {
    source: 'glassnews',
    version: GLASSNEWS_WEBHOOK_VERSION,
    eventKind: digest.eventKind,
    title: digest.title,
    summary: digest.summary ?? '',
    markdownBody: digest.markdownBody,
    items: digest.items,
    generatedAt: digest.generatedAt,
  }
  const rawBody = JSON.stringify(body)
  headers['Content-Type'] = 'application/json; charset=utf-8'
  if (secretKey) {
    headers['X-GlassNews-Signature-256'] = `sha256=${createHmac('sha256', secretKey).update(rawBody).digest('hex')}`
  }
  return { url: secret.url, method: 'POST', headers, body: rawBody, contentType: 'application/json' }
}
