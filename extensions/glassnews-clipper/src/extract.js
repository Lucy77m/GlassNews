(function (root) {
  'use strict'

  var CLIP_TITLE_MAX_LENGTH = 200
  var CLIP_QUOTE_MAX_LENGTH = 1200
  var CLIP_MAX_FEEDS = 10
  var MAX_PUBLIC_URL_LENGTH = 2048
  var CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES = 1.5 * 1024 * 1024
  var CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/
  var SAFE_FEED_TYPES = { 'application/rss+xml': true, 'application/atom+xml': true }
  var ALLOWED_TAGS = {}
  var DROP_WITH_CONTENT = {}

  ;[
    'article', 'section', 'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li',
    'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's', 'mark', 'a', 'img',
    'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'br',
    'span', 'time', 'sup', 'sub', 'small', 'cite', 'q', 'dl', 'dt', 'dd',
  ].forEach(function (tag) { ALLOWED_TAGS[tag] = true })

  ;[
    'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'svg', 'canvas',
    'noscript', 'link', 'meta', 'base', 'template', 'input', 'button', 'select', 'textarea',
    'option', 'video', 'audio', 'source', 'track', 'map', 'area',
  ].forEach(function (tag) { DROP_WITH_CONTENT[tag] = true })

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

  function normalizeTitle(raw) {
    var cleaned = collapseWhitespace(String(raw == null ? '' : raw).replace(/[<>]/g, ' '))
    if (cleaned.length > CLIP_TITLE_MAX_LENGTH) return sliceSafe(cleaned, CLIP_TITLE_MAX_LENGTH).trim()
    return cleaned
  }

  function safeQuery(doc, selector) {
    try {
      return doc.querySelector(selector)
    } catch (e) {
      return null
    }
  }

  function extractTitle(doc) {
    var raw = ''
    try {
      raw = doc && typeof doc.title === 'string' ? doc.title : ''
    } catch (e) {
      raw = ''
    }
    if (!collapseWhitespace(raw)) {
      var titleEl = safeQuery(doc, 'title')
      if (titleEl && titleEl.textContent) raw = titleEl.textContent
    }
    if (!collapseWhitespace(raw)) {
      var meta = safeQuery(doc, 'meta[property="og:title"]') || safeQuery(doc, 'meta[name="twitter:title"]')
      if (meta) raw = meta.getAttribute('content') || ''
    }
    if (!collapseWhitespace(raw)) {
      var heading = safeQuery(doc, 'h1')
      if (heading && heading.textContent) raw = heading.textContent
    }
    return normalizeTitle(raw)
  }

  function extractAuthor(doc) {
    var selectors = ['meta[name="author"]', 'meta[property="article:author"]', 'meta[name="byl"]']
    for (var i = 0; i < selectors.length; i += 1) {
      var el = safeQuery(doc, selectors[i])
      if (!el) continue
      var value = collapseWhitespace(el.getAttribute('content') || '')
      if (!value) continue
      if (/^https?:\/\//i.test(value)) continue
      return sliceSafe(value, 200)
    }
    var relAuthor = safeQuery(doc, 'a[rel="author"], [rel="author"]')
    if (relAuthor && relAuthor.textContent) {
      var text = collapseWhitespace(relAuthor.textContent)
      if (text) return sliceSafe(text, 200)
    }
    return ''
  }

  function normalizeExplicitDate(raw) {
    var text = collapseWhitespace(raw)
    if (!text) return undefined
    var match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(text)
    if (!match) return undefined
    var year = Number(match[1])
    var month = Number(match[2])
    var day = Number(match[3])
    if (month < 1 || month > 12 || day < 1) return undefined
    var daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    if (day > daysInMonth) return undefined
    var hour = match[4] === undefined ? 0 : Number(match[4])
    var minute = match[5] === undefined ? 0 : Number(match[5])
    var second = match[6] === undefined ? 0 : Number(match[6])
    if (hour > 23 || minute > 59 || second > 59) return undefined
    var iso = match[1] + '-' + match[2] + '-' + match[3]
    if (match[4] !== undefined) {
      iso += 'T' + match[4] + ':' + match[5] + ':' + String(second).padStart(2, '0')
      if (match[7]) iso += '.' + (match[7] + '00').slice(0, 3)
      var zone = match[8]
      if (zone && zone !== 'Z') zone = zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')
      iso += zone || 'Z'
    } else {
      iso += 'T00:00:00.000Z'
    }
    var date = new Date(iso)
    if (isNaN(date.getTime())) return undefined
    return date.toISOString()
  }

  function extractPublishedAt(doc) {
    var selectors = [
      'meta[property="article:published_time"]',
      'meta[itemprop="datePublished"]',
      'meta[name="date"]',
      'meta[name="pubdate"]',
      'meta[property="og:published_time"]',
    ]
    for (var i = 0; i < selectors.length; i += 1) {
      var el = safeQuery(doc, selectors[i])
      if (!el) continue
      var normalized = normalizeExplicitDate(el.getAttribute('content') || '')
      if (normalized) return normalized
    }
    var timeEl = safeQuery(doc, 'time[datetime]')
    if (timeEl) {
      var fromTime = normalizeExplicitDate(timeEl.getAttribute('datetime') || '')
      if (fromTime) return fromTime
    }
    return undefined
  }

  function extractPageMeta(doc) {
    var meta = {}
    var author = extractAuthor(doc)
    if (author) meta.author = author
    var publishedAt = extractPublishedAt(doc)
    if (publishedAt) meta.publishedAt = publishedAt
    return meta
  }

  function extractFeeds(doc, baseUrl) {
    var feeds = []
    var baseCheck = checkPublicHttpUrl(baseUrl)
    if (!baseCheck.ok) return feeds
    var links = []
    try {
      links = Array.prototype.slice.call(doc.querySelectorAll('link[rel~="alternate"]'))
    } catch (e) {
      links = []
    }
    var seen = Object.create(null)
    for (var i = 0; i < links.length && feeds.length < CLIP_MAX_FEEDS; i += 1) {
      var link = links[i]
      var rel = String(link.getAttribute('rel') || '').toLowerCase().split(/\s+/)
      if (rel.indexOf('alternate') === -1) continue
      var type = String(link.getAttribute('type') || '').trim().toLowerCase().split(';')[0].trim()
      if (!SAFE_FEED_TYPES[type]) continue
      var href = String(link.getAttribute('href') || '').trim()
      if (!href) continue
      var resolved
      try {
        resolved = new URL(href, baseCheck.url).toString()
      } catch (e) {
        continue
      }
      var check = checkPublicHttpUrl(resolved)
      if (!check.ok) continue
      if (seen[check.url]) continue
      seen[check.url] = true
      var title = normalizeTitle(link.getAttribute('title') || '')
      feeds.push({
        url: check.url,
        title: title || check.url,
        type: type,
      })
    }
    return feeds
  }

  function extractSelectionQuote(doc, overrideText) {
    var raw = ''
    if (typeof overrideText === 'string' && overrideText.trim()) {
      raw = overrideText
    } else {
      try {
        if (doc && typeof doc.getSelection === 'function') {
          var selection = doc.getSelection()
          if (selection && typeof selection.toString === 'function') raw = selection.toString() || ''
        }
      } catch (e) {
        raw = ''
      }
      if (!raw) {
        try {
          var view = doc && doc.defaultView
          if (view && typeof view.getSelection === 'function') {
            var winSelection = view.getSelection()
            if (winSelection && typeof winSelection.toString === 'function') raw = winSelection.toString() || ''
          }
        } catch (e) {
          raw = ''
        }
      }
    }
    var cleaned = collapseWhitespace(raw)
    var truncated = cleaned.length > CLIP_QUOTE_MAX_LENGTH
    var text = truncated ? sliceSafe(cleaned, CLIP_QUOTE_MAX_LENGTH).trim() : cleaned
    return { text: text, truncated: truncated }
  }

  function parsePixelMetric(raw) {
    if (raw === null || raw === undefined) return null
    var value = String(raw).trim().toLowerCase()
    if (!value) return null
    var match = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(value)
    if (!match) return null
    return Number(match[1])
  }

  function isTrackingPixel(el) {
    var width = parsePixelMetric(el.getAttribute('width'))
    var height = parsePixelMetric(el.getAttribute('height'))
    if (width !== null && width <= 1) return true
    if (height !== null && height <= 1) return true
    var style = String(el.getAttribute('style') || '').toLowerCase()
    if (/(?:^|;)\s*width\s*:\s*(?:0|1)(?:\.0+)?(?:px)?\s*(?:;|$)/.test(style)) return true
    if (/(?:^|;)\s*height\s*:\s*(?:0|1)(?:\.0+)?(?:px)?\s*(?:;|$)/.test(style)) return true
    var src = String(el.getAttribute('src') || '').toLowerCase()
    if (/(^|[\/_.-])(1x1|pixel|beacon|spacer|tracking)([\/_.-]|$)/.test(src)) return true
    return false
  }

  function resolveCleanUrl(raw, baseUrl) {
    var value = String(raw == null ? '' : raw).trim()
    if (!value) return null
    var resolved
    try {
      resolved = baseUrl ? new URL(value, baseUrl).toString() : new URL(value).toString()
    } catch (e) {
      return null
    }
    var check = checkPublicHttpUrl(resolved)
    return check.ok ? check.url : null
  }

  function copyTextAttr(el, target, name, maxLength) {
    var value = el.getAttribute(name)
    if (value === null || value === undefined) return
    var cleaned = collapseWhitespace(value)
    if (!cleaned) return
    target.setAttribute(name, sliceSafe(cleaned, maxLength || 300))
  }

  function cleanInto(node, parent, ctx) {
    if (!node) return
    if (node.nodeType === 3) {
      var text = node.data !== undefined ? node.data : node.textContent
      if (text) parent.appendChild(ctx.doc.createTextNode(String(text)))
      return
    }
    if (node.nodeType !== 1) return
    var tag = String(node.nodeName || '').toLowerCase()
    if (DROP_WITH_CONTENT[tag]) return
    if (tag === 'form') {
      var formChildren = node.childNodes || []
      for (var f = 0; f < formChildren.length; f += 1) cleanInto(formChildren[f], parent, ctx)
      return
    }
    if (!ALLOWED_TAGS[tag]) {
      var children = node.childNodes || []
      for (var c = 0; c < children.length; c += 1) cleanInto(children[c], parent, ctx)
      return
    }
    if (tag === 'img') {
      if (!ctx.includeImages) return
      if (isTrackingPixel(node)) return
      var src = resolveCleanUrl(node.getAttribute('src'), ctx.baseUrl)
      if (!src) return
      var img = ctx.doc.createElement('img')
      img.setAttribute('src', src)
      copyTextAttr(node, img, 'alt', 500)
      copyTextAttr(node, img, 'title', 300)
      parent.appendChild(img)
      return
    }
    var el = ctx.doc.createElement(tag)
    if (tag === 'a') {
      var href = node.getAttribute('href')
      if (href) {
        var cleanHref = resolveCleanUrl(href, ctx.baseUrl)
        if (cleanHref) el.setAttribute('href', cleanHref)
      }
      copyTextAttr(node, el, 'title', 300)
    } else {
      copyTextAttr(node, el, 'title', 300)
      if (tag === 'time') copyTextAttr(node, el, 'datetime', 80)
      if (tag === 'blockquote' || tag === 'q') copyTextAttr(node, el, 'cite', 500)
      if (tag === 'td' || tag === 'th') {
        var colspan = node.getAttribute('colspan')
        var rowspan = node.getAttribute('rowspan')
        if (colspan && /^\d{1,3}$/.test(colspan)) el.setAttribute('colspan', colspan)
        if (rowspan && /^\d{1,3}$/.test(rowspan)) el.setAttribute('rowspan', rowspan)
        var scope = String(node.getAttribute('scope') || '').toLowerCase()
        if (scope === 'row' || scope === 'col' || scope === 'rowgroup' || scope === 'colgroup') {
          el.setAttribute('scope', scope)
        }
      }
      if (tag === 'span' || tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'li') {
        var lang = String(node.getAttribute('lang') || '').trim()
        if (lang && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(lang)) el.setAttribute('lang', lang)
        var dir = String(node.getAttribute('dir') || '').toLowerCase()
        if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') el.setAttribute('dir', dir)
      }
    }
    if (tag !== 'br' && tag !== 'hr') {
      var inner = node.childNodes || []
      for (var i = 0; i < inner.length; i += 1) cleanInto(inner[i], el, ctx)
    }
    parent.appendChild(el)
  }

  function serializeContainer(container) {
    return container.innerHTML || ''
  }

  function collectTextNodes(node, out) {
    var children = node.childNodes || []
    for (var i = 0; i < children.length; i += 1) {
      var child = children[i]
      if (child.nodeType === 3) out.push(child)
      else if (child.nodeType === 1) collectTextNodes(child, out)
    }
  }

  function trimLastTextNode(container, excessBytes) {
    var nodes = []
    collectTextNodes(container, nodes)
    for (var i = nodes.length - 1; i >= 0; i -= 1) {
      var node = nodes[i]
      var text = String(node.data !== undefined ? node.data : node.textContent || '')
      if (!text.length) continue
      var cutChars = Math.min(text.length, Math.max(1, Math.ceil(excessBytes / 3) + 8))
      node.data = sliceSafe(text, Math.max(0, text.length - cutChars))
      return true
    }
    return false
  }

  function pruneContainer(container, maxBytes) {
    var html = serializeContainer(container)
    var bytes = utf8ByteLength(html)
    if (bytes <= maxBytes) return { html: html, byteLength: bytes, truncated: false }
    var guard = 0
    while (bytes > maxBytes && guard < 20000) {
      guard += 1
      if (!trimLastTextNode(container, bytes - maxBytes)) {
        if (container.childNodes && container.childNodes.length > 0) {
          container.removeChild(container.lastChild)
        } else {
          break
        }
      }
      html = serializeContainer(container)
      bytes = utf8ByteLength(html)
    }
    return { html: html, byteLength: bytes, truncated: true }
  }

  function buildCleanSnapshot(doc, options) {
    var opts = options || {}
    var requested = Number(opts.maxBytes)
    var maxBytes = requested > 0
      ? Math.min(Math.floor(requested), CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES)
      : CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES
    var includeImages = opts.includeImages !== false
    var baseUrl = typeof opts.url === 'string' ? opts.url : ''
    var baseCheck = checkPublicHttpUrl(baseUrl)
    var base = baseCheck.ok ? baseCheck.url : ''
    var container = doc.createElement('article')
    var source = null
    try {
      source = safeQuery(doc, 'article') || safeQuery(doc, 'main') || safeQuery(doc, '[role="main"]') || doc.body || doc.documentElement
    } catch (e) {
      source = null
    }
    if (!doc || !source) {
      var empty = serializeContainer(container)
      return { html: empty, byteLength: utf8ByteLength(empty), truncated: false }
    }
    if (opts.title && typeof opts.title === 'string') {
      var hasHeading = false
      try {
        hasHeading = Boolean(source.querySelector('h1'))
      } catch (e) {
        hasHeading = false
      }
      if (!hasHeading) {
        var normalizedTitle = normalizeTitle(opts.title)
        if (normalizedTitle) {
          var headingEl = doc.createElement('h1')
          headingEl.appendChild(doc.createTextNode(normalizedTitle))
          container.appendChild(headingEl)
        }
      }
    }
    var ctx = { doc: doc, baseUrl: base, includeImages: includeImages }
    var children = source.childNodes || []
    for (var i = 0; i < children.length; i += 1) cleanInto(children[i], container, ctx)
    return pruneContainer(container, Math.max(32, maxBytes))
  }

  function extractSnapshot(doc, options) {
    var opts = Object.assign({}, options || {})
    if (!opts.url) {
      try {
        opts.url = doc.location && doc.location.href ? String(doc.location.href) : ''
      } catch (e) {
        opts.url = ''
      }
    }
    if (!opts.title) opts.title = extractTitle(doc)
    return buildCleanSnapshot(doc, opts)
  }

  function extractPage(doc, options) {
    var opts = options || {}
    var rawUrl = typeof opts.url === 'string' ? opts.url : ''
    if (!rawUrl) {
      try {
        rawUrl = doc && doc.location && doc.location.href ? String(doc.location.href) : ''
      } catch (e) {
        rawUrl = ''
      }
    }
    var urlCheck = checkPublicHttpUrl(rawUrl)
    var title = normalizeTitle(extractTitle(doc))
    if (!urlCheck.ok) {
      var reason = urlCheck.error
      if (reason === 'private_host' || reason === 'invalid_host' || reason === 'ipv6_literal') reason = 'private_host'
      return {
        supported: false,
        reason: reason,
        url: sliceSafe(rawUrl, MAX_PUBLIC_URL_LENGTH),
        title: title,
      }
    }
    var url = urlCheck.url
    var quoteRes = extractSelectionQuote(doc, opts.selectionText)
    var meta = extractPageMeta(doc)
    var feeds = extractFeeds(doc, url)
    var result = {
      supported: true,
      url: url,
      title: title,
      quote: quoteRes.text,
      quoteTruncated: quoteRes.truncated,
      feeds: feeds,
    }
    if (meta.author) result.author = meta.author
    if (meta.publishedAt) result.publishedAt = meta.publishedAt
    if (opts.includeSnapshot) {
      var snap = extractSnapshot(doc, {
        url: url,
        title: title,
        maxBytes: opts.maxBytes,
        includeImages: opts.includeImages !== false,
      })
      result.snapshotHtml = snap.html
      result.snapshotTruncated = snap.truncated
      result.snapshotBytes = snap.byteLength
    }
    return result
  }

  var api = Object.freeze({
    CLIP_TITLE_MAX_LENGTH: CLIP_TITLE_MAX_LENGTH,
    CLIP_QUOTE_MAX_LENGTH: CLIP_QUOTE_MAX_LENGTH,
    CLIP_MAX_FEEDS: CLIP_MAX_FEEDS,
    CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES: CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
    utf8ByteLength: utf8ByteLength,
    checkPublicHttpUrl: checkPublicHttpUrl,
    normalizeTitle: normalizeTitle,
    extractTitle: extractTitle,
    extractPage: extractPage,
    extractSnapshot: extractSnapshot,
    buildCleanSnapshot: buildCleanSnapshot,
    extractFeeds: extractFeeds,
    extractPageMeta: extractPageMeta,
    extractSelectionQuote: extractSelectionQuote,
    normalizeExplicitDate: normalizeExplicitDate,
    isTrackingPixel: isTrackingPixel,
  })

  root.GlassNewsClipperExtract = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
