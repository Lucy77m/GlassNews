/* AndroidTest asset only. Denies extra app traffic and delegates the one approved call unmodified.
 * This adapter does not record response bodies, URLs supplied by the app, headers, or error strings. */
(function installW5PublicGate(probe) {
  'use strict'
  const approved = {
    'bbc-sport': 'https://feeds.bbci.co.uk/sport/rss.xml',
    'hn-thread': 'https://hn.algolia.com/api/v1/items/43279239',
    'bbc-technology-rss': 'https://feeds.bbci.co.uk/news/technology/rss.xml',
  }
  const article = 'https://news.ycombinator.com/item?id=43279239'
  const cap = window.Capacitor
  const url = Object.hasOwn(approved, probe) ? approved[probe] : ''
  const witness = '__GN_W5_PUBLIC_PROBE_GATE'
  if (!url || cap?.getPlatform?.() !== 'android' || typeof cap.nativePromise !== 'function' || window[witness]) return false

  const original = cap.nativePromise
  const status = {
    armed: false, allowed: 0, completed: false, httpStatus: null, timedOut: false,
    offlineReaderSuppressed: 0, otherBlocked: 0,
  }
  let requestId = null
  const refuse = () => Promise.reject(new Error('W5 scoped test permits only the selected public request'))
  const permittedHeaders = new Set(['accept', 'accept-language', 'user-agent', 'referer'])
  const filtered = function (plugin, method, args) {
    if (plugin === 'CapacitorHttp' || plugin === 'Browser') {
      status.otherBlocked++
      return refuse()
    }
    if (plugin !== 'GlassNewsLanTransfer') return original.apply(this, arguments)
    if (method === 'cancelBound' && status.allowed === 1 && requestId !== null && args?.requestId === requestId) {
      return original.apply(this, arguments)
    }
    if (!status.armed && method === 'requestBound' && probe === 'hn-thread' && args?.url === article) {
      status.offlineReaderSuppressed++
      return refuse()
    }
    const headers = Object.entries(args?.headers ?? {})
    if (!status.armed || status.allowed !== 0 || method !== 'requestBound' || args?.url !== url ||
        args.method !== 'GET' || args.scope !== 'public' || args.allowLan !== false || args.userInitiated !== false ||
        args.disableRedirects !== true ||
        args.data != null ||
        headers.some(([name, value]) => !permittedHeaders.has(name.toLowerCase()) || typeof value !== 'string' ||
          value.length > 768 || /[\r\n]/.test(value) || (name.toLowerCase() === 'referer' &&
            (probe !== 'hn-thread' || value !== 'https://news.ycombinator.com/'))) ||
        typeof args.requestId !== 'string' || args.requestId.length > 100) {
      status.otherBlocked++
      return refuse()
    }
    requestId = args.requestId
    status.allowed = 1
    return Promise.resolve(original.apply(this, arguments)).then((result) => {
      status.completed = true
      const code = result?.status
      if (Number.isInteger(code) && code >= 100 && code <= 599) status.httpStatus = code
      return result
    }, (error) => {
      status.completed = true
      status.timedOut = /^(?:request timed out|timeout|read timed out|connect timed out)(?:\b|$)/i.test(error?.message ?? '')
      throw error
    })
  }
  Object.defineProperty(window, witness, {
    value: Object.freeze({
      arm() {
        if (cap.nativePromise !== filtered || status.armed || status.otherBlocked || status.allowed) return false
        status.armed = true
        return true
      },
      state() { return { ...status, installed: cap.nativePromise === filtered } },
    }),
    writable: false, configurable: false,
  })
  cap.nativePromise = filtered
  return cap.nativePromise === filtered
})
