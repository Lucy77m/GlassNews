(function (root) {
  'use strict'

  var CLIP_INTENTS = Object.freeze(['read', 'later', 'dossier', 'feed'])
  var CLIP_MAX_URL_LENGTH = 4096
  var CLIP_TITLE_MAX_LENGTH = 200
  var CLIP_QUOTE_MAX_LENGTH = 1200
  var CLIP_MAX_FEEDS = 10
  var MAX_PUBLIC_URL_LENGTH = 2048
  var CLIPPER_BRIDGE_HOST = '127.0.0.1'
  var CLIPPER_BRIDGE_DEFAULT_PORT = 47621
  var CLIPPER_BRIDGE_PORT_MIN = 1024
  var CLIPPER_BRIDGE_PORT_MAX = 65535
  var CLIPPER_BRIDGE_TOKEN_HEADER = 'X-GlassNews-Clipper-Token'
  var CLIPPER_BRIDGE_MAX_BODY_BYTES = 2 * 1024 * 1024
  var CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES = 1.5 * 1024 * 1024
  var CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/
  var CONTROL_CHARS = /[\u0000-\u001f\u007f]/

  function utf8ByteLength(text) {
    var source = String(text == null ? '' : text)
    var bytes = 0
    for (var i = 0; i < source.length; i += 1) {
      var code = source.charCodeAt(i)
      if (code < 0x80) bytes += 1
      else if (code < 0x800) bytes += 2
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
        bytes += 4
        i += 1
      } else bytes += 3
    }
    return bytes
  }

  function sliceSafe(text, length) {
    if (length <= 0) return ''
    if (text.length <= length) return text
    var end = length
    var code = text.charCodeAt(end - 1)
    if (code >= 0xd800 && code <= 0xdbff) end -= 1
    return text.slice(0, end)
  }

  function collapseWhitespace(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function parseIPv4(host) {
    var match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
    if (!match) return null
    var parts = []
    for (var i = 1; i <= 4; i += 1) {
      var part = Number(match[i])
      if (!Number.isInteger(part) || part < 0 || part > 255) return null
      parts.push(part)
    }
    return parts
  }

  function isPrivateIPv4(octets) {
    var a = octets[0]
    var b = octets[1]
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    )
  }

  function isPrivateOrReservedHost(host) {
    if (!host) return true
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host === 'metadata.google.internal' ||
      host.slice(-10) === '.localhost' ||
      host.slice(-9) === '.internal' ||
      host.slice(-6) === '.local'
    ) {
      return true
    }
    var v4 = parseIPv4(host)
    if (v4) return isPrivateIPv4(v4)
    return false
  }

  function checkPublicHttpUrl(rawUrl) {
    var raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
    if (!raw) return { ok: false, error: 'missing_url' }
    if (raw.length > MAX_PUBLIC_URL_LENGTH) return { ok: false, error: 'too_long' }
    if (!/^https?:\/\//i.test(raw)) return { ok: false, error: 'unsupported_scheme' }
    if (CONTROL_OR_SPACE.test(raw) || raw.indexOf('\\') !== -1) return { ok: false, error: 'invalid_chars' }
    var parsed
    try {
      parsed = new URL(raw)
    } catch (e) {
      return { ok: false, error: 'invalid_url' }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'unsupported_scheme' }
    }
    if (parsed.username || parsed.password) return { ok: false, error: 'credentials' }
    if (parsed.host.indexOf('@') !== -1) return { ok: false, error: 'credentials' }
    if (parsed.port !== '' && parsed.port !== '80' && parsed.port !== '443') {
      return { ok: false, error: 'non_standard_port' }
    }
    if (parsed.protocol === 'http:' && parsed.port === '443') return { ok: false, error: 'port_mismatch' }
    if (parsed.protocol === 'https:' && parsed.port === '80') return { ok: false, error: 'port_mismatch' }
    var host = parsed.hostname.toLowerCase()
    if (!host) return { ok: false, error: 'invalid_host' }
    if (host.indexOf('[') !== -1 || host.indexOf(']') !== -1 || host.indexOf(':') !== -1) {
      return { ok: false, error: 'ipv6_literal' }
    }
    if (host.charAt(host.length - 1) === '.') return { ok: false, error: 'invalid_host' }
    if (
      host === 'localhost' ||
      host.slice(-10) === '.localhost' ||
      host.slice(-6) === '.local' ||
      host.slice(-9) === '.internal' ||
      host === 'metadata.google.internal'
    ) {
      return { ok: false, error: 'private_host' }
    }
    if (host.indexOf('.') === -1) return { ok: false, error: 'invalid_host' }
    if (isPrivateOrReservedHost(host)) return { ok: false, error: 'private_host' }
    return { ok: true, url: parsed.toString() }
  }

  function sanitizeTitle(raw) {
    var cleaned = collapseWhitespace(String(raw == null ? '' : raw).replace(/[<>]/g, ' '))
    var truncated = cleaned.length > CLIP_TITLE_MAX_LENGTH
    var text = truncated ? sliceSafe(cleaned, CLIP_TITLE_MAX_LENGTH).trim() : cleaned
    return { text: text, truncated: truncated }
  }

  function sanitizeQuote(raw) {
    var cleaned = collapseWhitespace(raw)
    var truncated = cleaned.length > CLIP_QUOTE_MAX_LENGTH
    var text = truncated ? sliceSafe(cleaned, CLIP_QUOTE_MAX_LENGTH).trim() : cleaned
    return { text: text, truncated: truncated }
  }

  function sanitizeClipperBridgePort(raw, fallback) {
    var fb = fallback === undefined ? CLIPPER_BRIDGE_DEFAULT_PORT : fallback
    var value = Number(raw)
    if (!Number.isInteger(value) || value < CLIPPER_BRIDGE_PORT_MIN || value > CLIPPER_BRIDGE_PORT_MAX) return fb
    return value
  }

  function buildClipProtocolUrl(input) {
    var src = input && typeof input === 'object' ? input : {}
    var urlCheck = checkPublicHttpUrl(src.url)
    if (!urlCheck.ok) return { ok: false, error: 'invalid_url', reason: urlCheck.error }
    var intent
    if (src.intent !== undefined && src.intent !== null && src.intent !== '') {
      if (typeof src.intent !== 'string' || CLIP_INTENTS.indexOf(src.intent) === -1) {
        return { ok: false, error: 'invalid_intent' }
      }
      intent = src.intent
    }
    var feed
    if (src.feed !== undefined && src.feed !== null && src.feed !== '') {
      var feedCheck = checkPublicHttpUrl(src.feed)
      if (!feedCheck.ok) return { ok: false, error: 'invalid_feed', reason: feedCheck.error }
      feed = feedCheck.url
    }
    var titleSan = sanitizeTitle(src.title)
    var quoteSan = sanitizeQuote(src.quote)
    var titleText = titleSan.text
    var quoteText = quoteSan.text
    var feedUrl = feed || ''
    var quoteTruncated = quoteSan.truncated
    var titleTruncated = titleSan.truncated
    var feedDropped = false

    function compose(nextTitle, nextQuote, nextFeed) {
      var parts = ['url=' + encodeURIComponent(urlCheck.url)]
      if (nextTitle) parts.push('title=' + encodeURIComponent(nextTitle))
      if (nextQuote) parts.push('quote=' + encodeURIComponent(nextQuote))
      if (intent) parts.push('intent=' + intent)
      if (nextFeed) parts.push('feed=' + encodeURIComponent(nextFeed))
      return 'glassnews://clip?' + parts.join('&')
    }

    function fitText(text, build) {
      if (!text) return { text: '', shortened: false }
      if (build(text).length <= CLIP_MAX_URL_LENGTH) return { text: text, shortened: false }
      var low = 0
      var high = text.length
      var best = ''
      while (low <= high) {
        var mid = (low + high) >> 1
        var candidate = sliceSafe(text, mid).trim()
        if (build(candidate).length <= CLIP_MAX_URL_LENGTH) {
          best = candidate
          low = mid + 1
        } else {
          high = mid - 1
        }
      }
      return { text: best, shortened: best.length < text.length }
    }

    var link = compose(titleText, quoteText, feedUrl)
    if (link.length > CLIP_MAX_URL_LENGTH && quoteText) {
      var fittedQuote = fitText(quoteText, function (next) { return compose(titleText, next, feedUrl) })
      quoteText = fittedQuote.text
      if (fittedQuote.shortened) quoteTruncated = true
      link = compose(titleText, quoteText, feedUrl)
    }
    if (link.length > CLIP_MAX_URL_LENGTH && titleText) {
      var fittedTitle = fitText(titleText, function (next) { return compose(next, quoteText, feedUrl) })
      titleText = fittedTitle.text
      if (fittedTitle.shortened) titleTruncated = true
      link = compose(titleText, quoteText, feedUrl)
    }
    if (link.length > CLIP_MAX_URL_LENGTH && feedUrl) {
      feedDropped = true
      feedUrl = ''
      link = compose(titleText, quoteText, '')
    }
    if (link.length > CLIP_MAX_URL_LENGTH || CONTROL_OR_SPACE.test(link) || CONTROL_CHARS.test(link)) {
      return { ok: false, error: 'link_too_long' }
    }
    return {
      ok: true,
      url: link,
      title: titleText || undefined,
      quote: quoteText,
      intent: intent,
      feed: feedUrl || undefined,
      quoteTruncated: quoteTruncated,
      titleTruncated: titleTruncated,
      feedDropped: feedDropped,
    }
  }

  /** The picked feed first, then the others in page order. Every way of sending offers the same list. */
  function orderFeeds(selected, candidates) {
    var ordered = []
    var all = [selected].concat(Array.isArray(candidates) ? candidates : [])
    for (var i = 0; i < all.length && ordered.length < CLIP_MAX_FEEDS; i += 1) {
      var check = checkPublicHttpUrl(all[i])
      if (check.ok && ordered.indexOf(check.url) === -1) ordered.push(check.url)
    }
    return ordered
  }

  function buildBridgeClipPayload(input) {
    var src = input && typeof input === 'object' ? input : {}
    var urlCheck = checkPublicHttpUrl(src.url)
    if (!urlCheck.ok) return { ok: false, error: 'invalid_url', reason: urlCheck.error }
    var intent
    if (src.intent !== undefined && src.intent !== null && src.intent !== '') {
      if (typeof src.intent !== 'string' || CLIP_INTENTS.indexOf(src.intent) === -1) {
        return { ok: false, error: 'invalid_intent' }
      }
      intent = src.intent
    }
    var titleSan = sanitizeTitle(src.title)
    var quoteSan = sanitizeQuote(src.quote)
    var feeds = []
    if (src.feeds !== undefined && src.feeds !== null) {
      if (!Array.isArray(src.feeds)) return { ok: false, error: 'invalid_feeds' }
      if (src.feeds.length > CLIP_MAX_FEEDS) return { ok: false, error: 'too_many_feeds' }
      var seen = Object.create(null)
      for (var i = 0; i < src.feeds.length; i += 1) {
        var item = src.feeds[i]
        if (typeof item !== 'string') return { ok: false, error: 'invalid_feeds' }
        var feedCheck = checkPublicHttpUrl(item)
        if (!feedCheck.ok) return { ok: false, error: 'invalid_feed', reason: feedCheck.error }
        if (!seen[feedCheck.url]) {
          seen[feedCheck.url] = true
          feeds.push(feedCheck.url)
        }
      }
    }
    var snapshotHtml
    if (src.snapshotHtml !== undefined && src.snapshotHtml !== null && src.snapshotHtml !== '') {
      if (typeof src.snapshotHtml !== 'string') return { ok: false, error: 'invalid_snapshot' }
      if (src.snapshotHtml.indexOf('\u0000') !== -1) return { ok: false, error: 'invalid_snapshot' }
      if (/<\s*script\b/i.test(src.snapshotHtml)) return { ok: false, error: 'unsafe_snapshot' }
      if (utf8ByteLength(src.snapshotHtml) > CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES) {
        return { ok: false, error: 'snapshot_too_large' }
      }
      snapshotHtml = src.snapshotHtml
    }
    var payload = { url: urlCheck.url }
    if (titleSan.text) payload.title = titleSan.text
    if (quoteSan.text) payload.quote = quoteSan.text
    if (intent) payload.intent = intent
    if (feeds.length > 0) payload.feeds = feeds
    if (snapshotHtml) payload.snapshotHtml = snapshotHtml
    return {
      ok: true,
      payload: payload,
      titleTruncated: titleSan.truncated,
      quoteTruncated: quoteSan.truncated,
    }
  }

  function buildPortableClipPackage(input, labels) {
    var src = input && typeof input === 'object' ? input : {}
    var urlCheck = checkPublicHttpUrl(src.url)
    if (!urlCheck.ok) return { ok: false, error: 'invalid_url', reason: urlCheck.error }
    var L = Object.assign(
      {
        heading: 'GlassNews Clip Package',
        title: 'Title',
        url: 'URL',
        author: 'Author',
        publishedAt: 'Published',
        quote: 'Quote',
        feeds: 'RSS feeds',
      },
      labels || {}
    )
    var titleSan = sanitizeTitle(src.title)
    var quoteSan = sanitizeQuote(src.quote)
    var author = sliceSafe(collapseWhitespace(src.author), 200)
    var publishedAt = sliceSafe(collapseWhitespace(src.publishedAt), 64)
    var feeds = orderFeeds(undefined, src.feeds)
    var lines = [
      L.heading,
      L.title + ': ' + (titleSan.text || urlCheck.url),
      L.url + ': ' + urlCheck.url,
    ]
    if (author) lines.push(L.author + ': ' + author)
    if (publishedAt) lines.push(L.publishedAt + ': ' + publishedAt)
    if (feeds.length > 0) {
      lines.push(L.feeds + ':')
      for (var j = 0; j < feeds.length; j += 1) lines.push('- ' + feeds[j])
    }
    if (quoteSan.text) {
      lines.push('')
      lines.push(L.quote + ':')
      lines.push('> ' + quoteSan.text)
    }
    return { ok: true, text: lines.join('\n'), quoteTruncated: quoteSan.truncated }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function buildOfflineHtmlFileName(title, url) {
    var base = collapseWhitespace(title)
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
    if (!base) {
      try {
        base = new URL(url).hostname
      } catch (e) {
        base = 'clip'
      }
    }
    base = sliceSafe(base, 60).replace(/^-+|-+$/g, '') || 'clip'
    return 'glassnews-clip-' + base + '.html'
  }

  function isSafeOfflineBody(html) {
    if (typeof html !== 'string') return false
    if (/<\s*(script|iframe|object|embed|style|link|meta|base|form)\b/i.test(html)) return false
    if (/\son[a-z]+\s*=/i.test(html)) return false
    if (/javascript\s*:/i.test(html)) return false
    return true
  }

  function buildOfflineHtml(input) {
    var src = input && typeof input === 'object' ? input : {}
    var urlCheck = checkPublicHttpUrl(src.url)
    if (!urlCheck.ok) return { ok: false, error: 'invalid_url', reason: urlCheck.error }
    var titleSan = sanitizeTitle(src.title)
    var quoteSan = sanitizeQuote(src.quote)
    var title = titleSan.text || urlCheck.url
    var author = sliceSafe(collapseWhitespace(src.author), 200)
    var publishedAt = sliceSafe(collapseWhitespace(src.publishedAt), 64)
    var bodyHtml = typeof src.bodyHtml === 'string' ? src.bodyHtml : ''
    if (bodyHtml && !isSafeOfflineBody(bodyHtml)) return { ok: false, error: 'unsafe_body' }
    var lang = typeof src.lang === 'string' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(src.lang.trim())
      ? src.lang.trim()
      : 'zh-CN'
    var metaParts = []
    if (author) metaParts.push(escapeHtml(author))
    if (publishedAt) metaParts.push(escapeHtml(publishedAt))
    metaParts.push('<a href="' + escapeHtml(urlCheck.url) + '" rel="noreferrer noopener">' + escapeHtml(urlCheck.url) + '</a>')
    var styles = [
      ':root{color-scheme:light}',
      'body{margin:0;background:#F7F3EA;color:#1F1B16;font-family:Georgia,"Noto Serif SC","Songti SC",serif;line-height:1.75}',
      'article{max-width:720px;margin:0 auto;padding:40px 24px 64px}',
      'h1{font-size:2rem;line-height:1.25;margin:0 0 16px}',
      '.gn-meta{font-family:"Segoe UI",system-ui,sans-serif;font-size:0.85rem;color:#5F574C;border-bottom:1px solid #D8CFC1;padding-bottom:12px;word-break:break-word}',
      '.gn-meta a{color:#1B54C6;word-break:break-all}',
      'blockquote{margin:20px 0;padding:12px 16px;border-left:3px solid #AD3A29;background:#FCF9F3;color:#2C2620}',
      'img{max-width:100%;height:auto}',
      'pre{overflow:auto;background:#EFEAE0;padding:12px}',
      'a{color:#1B54C6}',
    ].join('')
    var html = [
      '<!DOCTYPE html>',
      '<html lang="' + escapeHtml(lang) + '">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">',
      '<meta name="glassnews-source-url" content="' + escapeHtml(urlCheck.url) + '">',
      '<title>' + escapeHtml(title) + '</title>',
      '<style>' + styles + '</style>',
      '</head>',
      '<body>',
      '<article>',
      '<h1>' + escapeHtml(title) + '</h1>',
      '<p class="gn-meta">' + metaParts.join(' · ') + '</p>',
      quoteSan.text ? '<blockquote>' + escapeHtml(quoteSan.text) + '</blockquote>' : '',
      bodyHtml,
      '</article>',
      '</body>',
      '</html>',
    ].join('\n')
    return {
      ok: true,
      html: html,
      fileName: buildOfflineHtmlFileName(title, urlCheck.url),
      quoteTruncated: quoteSan.truncated,
    }
  }

  var api = Object.freeze({
    CLIP_INTENTS: CLIP_INTENTS,
    CLIP_MAX_URL_LENGTH: CLIP_MAX_URL_LENGTH,
    CLIP_TITLE_MAX_LENGTH: CLIP_TITLE_MAX_LENGTH,
    CLIP_QUOTE_MAX_LENGTH: CLIP_QUOTE_MAX_LENGTH,
    CLIP_MAX_FEEDS: CLIP_MAX_FEEDS,
    CLIPPER_BRIDGE_HOST: CLIPPER_BRIDGE_HOST,
    CLIPPER_BRIDGE_DEFAULT_PORT: CLIPPER_BRIDGE_DEFAULT_PORT,
    CLIPPER_BRIDGE_PORT_MIN: CLIPPER_BRIDGE_PORT_MIN,
    CLIPPER_BRIDGE_PORT_MAX: CLIPPER_BRIDGE_PORT_MAX,
    CLIPPER_BRIDGE_TOKEN_HEADER: CLIPPER_BRIDGE_TOKEN_HEADER,
    CLIPPER_BRIDGE_MAX_BODY_BYTES: CLIPPER_BRIDGE_MAX_BODY_BYTES,
    CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES: CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
    utf8ByteLength: utf8ByteLength,
    checkPublicHttpUrl: checkPublicHttpUrl,
    isPublicHttpUrl: checkPublicHttpUrl,
    sanitizeTitle: sanitizeTitle,
    sanitizeQuote: sanitizeQuote,
    sanitizeClipperBridgePort: sanitizeClipperBridgePort,
    buildClipProtocolUrl: buildClipProtocolUrl,
    orderFeeds: orderFeeds,
    buildBridgeClipPayload: buildBridgeClipPayload,
    buildPortableClipPackage: buildPortableClipPackage,
    buildOfflineHtml: buildOfflineHtml,
    buildOfflineHtmlFileName: buildOfflineHtmlFileName,
    escapeHtml: escapeHtml,
  })

  root.GlassNewsClipBuilder = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
