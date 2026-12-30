(function () {
  'use strict'

  var B = globalThis.GlassNewsClipBuilder
  var PENDING_TTL_MS = 120000
  var PING_TIMEOUT_MS = 3500
  /** The receiver gives up on a request after the same time. */
  var CLIP_TIMEOUT_MS = 15000
  var targetTabId = null
  var page = null
  var author = ''
  var publishedAt = ''
  var feeds = []
  var busy = false
  var pendingIntent = null

  function el(id) {
    return document.getElementById(id)
  }

  function msg(key, subs) {
    try {
      var value = chrome.i18n.getMessage(key, subs)
      return value || key
    } catch (e) {
      return key
    }
  }

  function applyI18n() {
    var textNodes = document.querySelectorAll('[data-i18n]')
    for (var i = 0; i < textNodes.length; i += 1) {
      textNodes[i].textContent = msg(textNodes[i].getAttribute('data-i18n'))
    }
    var placeholders = document.querySelectorAll('[data-i18n-placeholder]')
    for (var p = 0; p < placeholders.length; p += 1) {
      placeholders[p].setAttribute('placeholder', msg(placeholders[p].getAttribute('data-i18n-placeholder')))
    }
    var titles = document.querySelectorAll('[data-i18n-title]')
    for (var t = 0; t < titles.length; t += 1) {
      titles[t].setAttribute('title', msg(titles[t].getAttribute('data-i18n-title')))
    }
    var lang = ''
    try {
      lang = chrome.i18n.getUILanguage ? chrome.i18n.getUILanguage() : ''
    } catch (e) {
      lang = ''
    }
    if (lang) document.documentElement.lang = lang
    document.title = msg('popupTitle')
  }

  function storageArea(areaName) {
    try {
      if (chrome.storage && chrome.storage[areaName]) return chrome.storage[areaName]
    } catch (e) {
      // fall through
    }
    try {
      return chrome.storage ? chrome.storage.local : null
    } catch (e) {
      return null
    }
  }

  function storageGet(areaName, keys) {
    return new Promise(function (resolve) {
      var area = storageArea(areaName)
      if (!area) {
        resolve({})
        return
      }
      try {
        area.get(keys, function (data) {
          void chrome.runtime.lastError
          resolve(data || {})
        })
      } catch (e) {
        resolve({})
      }
    })
  }

  function storageSet(areaName, obj) {
    return new Promise(function (resolve, reject) {
      var area = storageArea(areaName)
      if (!area) {
        reject(new Error('storage_unavailable'))
        return
      }
      try {
        area.set(obj, function () {
          var error = chrome.runtime.lastError
          if (error) reject(new Error(error.message || 'storage_failed'))
          else resolve()
        })
      } catch (e) {
        reject(e)
      }
    })
  }

  function storageRemove(areaName, keys) {
    return new Promise(function (resolve) {
      var area = storageArea(areaName)
      if (!area) {
        resolve()
        return
      }
      try {
        area.remove(keys, function () {
          void chrome.runtime.lastError
          resolve()
        })
      } catch (e) {
        resolve()
      }
    })
  }

  function queryActiveTab() {
    return new Promise(function (resolve) {
      try {
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          void chrome.runtime.lastError
          resolve(Array.isArray(tabs) && tabs[0] ? tabs[0] : null)
        })
      } catch (e) {
        resolve(null)
      }
    })
  }

  function executeScript(details) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.scripting.executeScript(details, function (results) {
          var error = chrome.runtime.lastError
          if (error) {
            reject(new Error(error.message || 'script_failed'))
            return
          }
          resolve(results || [])
        })
      } catch (e) {
        reject(e)
      }
    })
  }

  function resultValue(results) {
    return Array.isArray(results) && results[0] && 'result' in results[0] ? results[0].result : null
  }

  function injectExtract(tabId, selectionText) {
    return executeScript({ target: { tabId: tabId }, files: ['extract.js'] }).then(function () {
      return executeScript({
        target: { tabId: tabId },
        func: function (opts) {
          var api = globalThis.GlassNewsClipperExtract
          if (!api) return { supported: false, reason: 'extractor_missing' }
          var pageUrl = ''
          try {
            pageUrl = location.href
          } catch (e) {
            pageUrl = ''
          }
          return api.extractPage(document, {
            url: pageUrl,
            selectionText: opts && typeof opts.selectionText === 'string' ? opts.selectionText : '',
          })
        },
        args: [{ selectionText: selectionText || '' }],
      })
    }).then(resultValue)
  }

  function injectSnapshot(tabId, pageUrl, includeImages) {
    return executeScript({
      target: { tabId: tabId },
      func: function (opts) {
        var api = globalThis.GlassNewsClipperExtract
        if (!api) return null
        return api.extractSnapshot(document, {
          url: opts && typeof opts.url === 'string' ? opts.url : '',
          maxBytes: opts && typeof opts.maxBytes === 'number' ? opts.maxBytes : undefined,
          includeImages: !opts || opts.includeImages !== false,
        })
      },
      args: [{
        url: pageUrl,
        maxBytes: B.CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
        includeImages: includeImages,
      }],
    }).then(resultValue)
  }

  function readBridgeForm() {
    var portRaw = String(el('bridge-port').value || '').trim()
    var portNum = Number(portRaw)
    var token = String(el('bridge-token').value || '').trim()
    return {
      port: portNum,
      portValid: /^\d+$/.test(portRaw) &&
        Number.isInteger(portNum) &&
        portNum >= B.CLIPPER_BRIDGE_PORT_MIN &&
        portNum <= B.CLIPPER_BRIDGE_PORT_MAX,
      token: token,
    }
  }

  function bridgeHeaders(token, contentType) {
    var headers = {}
    headers[B.CLIPPER_BRIDGE_TOKEN_HEADER] = token
    if (contentType) headers['Content-Type'] = contentType
    return headers
  }

  /**
   * One request to the bridge, answer included. After the deadline it is stopped and fails with `timeout`,
   * even if the browser never settles it. Nothing is ever sent again by itself.
   */
  function askBridge(path, options, timeoutMs, readAnswer) {
    var form = readBridgeForm()
    var controller = new AbortController()
    var timer
    var deadline = new Promise(function (_resolve, reject) {
      timer = setTimeout(function () {
        reject({ code: 'timeout' })
        controller.abort()
      }, timeoutMs)
    })
    var answer = fetch('http://' + B.CLIPPER_BRIDGE_HOST + ':' + form.port + path, Object.assign({
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    }, options)).then(readAnswer)
    return Promise.race([answer, deadline]).finally(function () {
      clearTimeout(timer)
    })
  }

  function refreshBridgeUi() {
    var form = readBridgeForm()
    var configured = form.portValid && Boolean(form.token)
    var badge = el('bridge-badge')
    badge.textContent = configured ? msg('bridgeStatusConfigured') : msg('bridgeStatusNotConfigured')
    badge.setAttribute('data-state', configured ? 'ok' : 'idle')
    var attach = el('attach-snapshot')
    attach.disabled = !configured
    if (!configured) attach.checked = false
    var hint = el('bridge-attach-hint')
    if (configured) {
      hint.hidden = true
      hint.textContent = ''
    } else {
      hint.hidden = false
      hint.textContent = msg('bridgeNotConfiguredHint')
    }
  }

  function setStatus(id, text, kind) {
    var node = el(id)
    node.textContent = text || ''
    if (kind) node.setAttribute('data-state', kind)
    else node.removeAttribute('data-state')
  }

  function loadBridgeConfig() {
    return storageGet('local', ['bridgePort', 'bridgeToken']).then(function (data) {
      var port = B.sanitizeClipperBridgePort(data && data.bridgePort, B.CLIPPER_BRIDGE_DEFAULT_PORT)
      var token = data && typeof data.bridgeToken === 'string' ? data.bridgeToken.trim() : ''
      el('bridge-port').value = String(port)
      el('bridge-token').value = token
      refreshBridgeUi()
    })
  }

  function handleBridgeSave() {
    var form = readBridgeForm()
    if (!form.portValid) {
      setStatus('bridge-status', msg('bridgePortInvalid'), 'error')
      return
    }
    if (!form.token) {
      setStatus('bridge-status', msg('bridgePairingIncomplete'), 'error')
      return
    }
    storageSet('local', { bridgePort: form.port, bridgeToken: form.token }).then(function () {
      refreshBridgeUi()
      setStatus('bridge-status', msg('bridgeSaved'), 'ok')
    }, function () {
      setStatus('bridge-status', msg('errorGeneric'), 'error')
    })
  }

  function handleBridgeClear() {
    storageRemove('local', ['bridgeToken']).then(function () {
      el('bridge-token').value = ''
      refreshBridgeUi()
      setStatus('bridge-status', msg('bridgeCleared'), 'ok')
    })
  }

  function handleBridgeTest() {
    var form = readBridgeForm()
    if (!form.portValid) {
      setStatus('bridge-status', msg('bridgePortInvalid'), 'error')
      return
    }
    if (!form.token) {
      setStatus('bridge-status', msg('bridgePairingIncomplete'), 'error')
      return
    }
    setStatus('bridge-status', msg('bridgeTestRunning'), 'info')
    askBridge('/v1/ping', { method: 'GET', headers: bridgeHeaders(form.token) }, PING_TIMEOUT_MS, function (res) {
      if (res.status === 401) throw { code: 'auth' }
      if (res.status === 403) throw { code: 'origin' }
      if (!res.ok) throw { code: 'http' }
      return res.json()
    }).then(function (data) {
      if (data && data.ok === true && data.service === 'glassnews-clipper-bridge') {
        setStatus('bridge-status', msg('bridgeTestOk'), 'ok')
      } else {
        setStatus('bridge-status', msg('bridgeTestFail'), 'error')
      }
    }).catch(function (error) {
      var code = error && error.code
      if (code === 'auth') setStatus('bridge-status', msg('errorBridgeAuth'), 'error')
      else if (code === 'origin') setStatus('bridge-status', msg('errorBridgeOrigin'), 'error')
      else setStatus('bridge-status', msg('bridgeTestFail'), 'error')
    })
  }

  function renderUnsupported(reasonKey) {
    el('notice-loading').hidden = true
    el('clip-content').hidden = true
    el('notice-unsupported').hidden = false
    el('unsupported-reason').textContent = msg(reasonKey)
  }

  function updateQuoteCounter() {
    var quote = el('clip-quote').value || ''
    el('quote-counter').textContent = String(quote.length) + ' / ' + String(B.CLIP_QUOTE_MAX_LENGTH)
  }

  function renderFeeds() {
    var list = el('feeds-list')
    var none = el('feeds-none')
    while (list.firstChild) list.removeChild(list.firstChild)
    var feedButton = document.querySelector('.gn-intent-btn[data-intent="feed"]')
    if (!feeds || feeds.length === 0) {
      none.hidden = false
      list.hidden = true
      if (feedButton) feedButton.disabled = true
      return
    }
    none.hidden = true
    list.hidden = false
    for (var i = 0; i < feeds.length; i += 1) {
      var feed = feeds[i]
      var item = document.createElement('li')
      item.className = 'gn-feed-item'
      var label = document.createElement('label')
      label.className = 'gn-feed-label'
      var radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'feed-choice'
      radio.value = feed.url
      radio.checked = i === 0
      var texts = document.createElement('span')
      texts.className = 'gn-feed-text'
      var name = document.createElement('span')
      name.className = 'gn-feed-name'
      name.textContent = feed.title || feed.url
      var url = document.createElement('span')
      url.className = 'gn-feed-url'
      url.textContent = feed.url
      texts.appendChild(name)
      texts.appendChild(url)
      label.appendChild(radio)
      label.appendChild(texts)
      item.appendChild(label)
      list.appendChild(item)
    }
    if (feedButton) feedButton.disabled = false
  }

  function highlightPendingIntent() {
    if (!pendingIntent) return
    var target = document.querySelector('.gn-intent-btn[data-intent="' + pendingIntent + '"]')
    if (target && !target.disabled) target.classList.add('is-recommended')
  }

  function selectedFeedUrl() {
    var checked = document.querySelector('input[name="feed-choice"]:checked')
    return checked ? String(checked.value || '') : ''
  }

  function renderPage(result) {
    el('notice-loading').hidden = true
    el('notice-unsupported').hidden = true
    el('clip-content').hidden = false
    page = result
    author = typeof result.author === 'string' ? result.author : ''
    publishedAt = typeof result.publishedAt === 'string' ? result.publishedAt : ''
    feeds = Array.isArray(result.feeds) ? result.feeds : []
    el('clip-title').value = result.title || ''
    el('clip-url').textContent = result.url || ''
    var host = ''
    try {
      host = new URL(result.url).hostname
    } catch (e) {
      host = ''
    }
    el('page-host').textContent = host
    var metaLine = el('page-meta')
    var metaParts = []
    if (author) metaParts.push(author)
    if (publishedAt) metaParts.push(publishedAt.slice(0, 10))
    metaLine.textContent = metaParts.join(' · ')
    metaLine.hidden = metaParts.length === 0
    el('clip-quote').value = result.quote || ''
    var truncatedNotice = el('quote-truncated')
    truncatedNotice.hidden = result.quoteTruncated !== true
    truncatedNotice.textContent = msg('quoteTruncatedNotice', [String(B.CLIP_QUOTE_MAX_LENGTH)])
    updateQuoteCounter()
    renderFeeds()
    highlightPendingIntent()
    refreshBridgeUi()
  }

  function setIntentBusy(isBusy) {
    var buttons = document.querySelectorAll('.gn-intent-btn')
    for (var i = 0; i < buttons.length; i += 1) {
      var button = buttons[i]
      var isFeedButton = button.getAttribute('data-intent') === 'feed'
      button.disabled = isBusy || (isFeedButton && feeds.length === 0)
    }
  }

  function launchProtocol(link) {
    try {
      var anchor = document.createElement('a')
      anchor.href = link
      anchor.rel = 'noopener noreferrer'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
    } catch (e) {
      try {
        window.location.href = link
      } catch (err) {
        // ignore
      }
    }
  }

  function sendViaProtocol(intent, title, quote, feedUrl) {
    var built = B.buildClipProtocolUrl({
      url: page.url,
      title: title,
      quote: quote,
      intent: intent,
      feed: feedUrl || undefined,
    })
    if (!built.ok) {
      var key = 'errorGeneric'
      if (built.error === 'link_too_long') key = 'errorProtocolTooLong'
      else if (built.error === 'invalid_url' || built.error === 'invalid_feed') key = 'errorInvalidUrl'
      setStatus('action-status', msg(key), 'error')
      return Promise.resolve()
    }
    var status = msg('feedbackProtocolLaunched')
    if (built.quoteTruncated || built.titleTruncated || built.feedDropped) {
      status += ' ' + msg('linkTrimmedNotice')
    }
    setStatus('action-status', status, 'ok')
    launchProtocol(built.url)
    return Promise.resolve()
  }

  function sendViaBridge(intent, title, quote, feedUrl) {
    var form = readBridgeForm()
    if (!form.portValid) {
      setStatus('action-status', msg('bridgePortInvalid'), 'error')
      return Promise.resolve()
    }
    if (!form.token) {
      setStatus('action-status', msg('errorBridgeNotConfigured'), 'error')
      return Promise.resolve()
    }
    if (targetTabId === null) {
      setStatus('action-status', msg('errorBridgeNotConfigured'), 'error')
      return Promise.resolve()
    }
    setStatus('action-status', msg('feedbackBridgeSending'), 'info')
    return injectSnapshot(targetTabId, page.url, true).then(function (snap) {
      if (!snap || typeof snap.html !== 'string') throw { code: 'snapshot' }
      var built = B.buildBridgeClipPayload({
        url: page.url,
        title: title,
        quote: quote,
        intent: intent,
        feeds: B.orderFeeds(feedUrl, feeds.map(function (feed) { return feed.url })),
        snapshotHtml: snap.html,
      })
      if (!built.ok) throw { code: 'payload', error: built.error }
      return askBridge('/v1/clip', {
        method: 'POST',
        headers: bridgeHeaders(form.token, 'application/json'),
        body: JSON.stringify(built.payload),
      }, CLIP_TIMEOUT_MS, function (res) {
        if (res.status === 202) return 'sent'
        if (res.status === 401) return 'errorBridgeAuth'
        if (res.status === 403) return 'errorBridgeOrigin'
        if (res.status === 413) return 'errorSnapshotTooLarge'
        if (res.status === 400) return 'errorBridgeRejected'
        if (res.status !== 429) return 'errorGeneric'
        return res.json().catch(function () { return null }).then(function (body) {
          return body && body.error === 'queue_full' ? 'errorBridgeQueueFull' : 'errorBridgeRateLimit'
        })
      }).then(function (outcome) {
        if (outcome !== 'sent') {
          setStatus('action-status', msg(outcome), 'error')
          return
        }
        var text = msg('feedbackBridgeSent')
        if (built.quoteTruncated || built.titleTruncated || snap.truncated) text += ' ' + msg('linkTrimmedNotice')
        setStatus('action-status', text, 'ok')
      })
    }).catch(function (error) {
      var code = error && error.code
      if (code === 'timeout') {
        setStatus('action-status', msg('errorBridgeTimeout'), 'error')
        return
      }
      if (code === 'snapshot') {
        setStatus('action-status', msg('errorSnapshotFailed'), 'error')
        return
      }
      if (code === 'payload') {
        var mapped = 'errorGeneric'
        if (error.error === 'snapshot_too_large' || error.error === 'unsafe_snapshot' || error.error === 'invalid_snapshot') {
          mapped = 'errorSnapshotTooLarge'
        } else if (error.error === 'invalid_url' || error.error === 'invalid_feed') {
          mapped = 'errorInvalidUrl'
        }
        setStatus('action-status', msg(mapped), 'error')
        return
      }
      setStatus('action-status', msg('errorBridgeNetwork'), 'error')
    })
  }

  function handleClip(intent) {
    if (busy || !page || page.supported !== true) return
    if (intent === 'feed' && feeds.length === 0) {
      setStatus('action-status', msg('feedsNone'), 'error')
      return
    }
    var useBridge = el('attach-snapshot').checked
    busy = true
    setIntentBusy(true)
    var title = el('clip-title').value
    var quote = el('clip-quote').value
    var feedUrl = selectedFeedUrl()
    var action = useBridge
      ? sendViaBridge(intent, title, quote, feedUrl)
      : sendViaProtocol(intent, title, quote, feedUrl)
    action.then(function () {
      busy = false
      setIntentBusy(false)
    }, function () {
      busy = false
      setIntentBusy(false)
    })
  }

  function portableLabels() {
    return {
      heading: msg('packageHeading'),
      title: msg('packageTitleLabel'),
      url: msg('packageUrlLabel'),
      author: msg('packageAuthorLabel'),
      publishedAt: msg('packagePublishedLabel'),
      quote: msg('packageQuoteLabel'),
      feeds: msg('packageFeedsLabel'),
    }
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () {
        return true
      }, function () {
        return fallbackCopy(text)
      })
    }
    return Promise.resolve(fallbackCopy(text))
  }

  function fallbackCopy(text) {
    try {
      var area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.top = '-999px'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      var ok = false
      try {
        ok = document.execCommand('copy')
      } catch (e) {
        ok = false
      }
      document.body.removeChild(area)
      return ok
    } catch (e) {
      return false
    }
  }

  function handleCopyPackage() {
    if (!page || page.supported !== true) return
    var built = B.buildPortableClipPackage({
      url: page.url,
      title: el('clip-title').value,
      quote: el('clip-quote').value,
      author: author,
      publishedAt: publishedAt,
      feeds: feeds.map(function (feed) { return feed.url }),
    }, portableLabels())
    if (!built.ok) {
      setStatus('fallback-status', msg('errorInvalidUrl'), 'error')
      return
    }
    copyText(built.text).then(function (ok) {
      if (ok) {
        var text = msg('fallbackCopied')
        if (built.quoteTruncated) text += ' ' + msg('quoteTruncatedNotice', [String(B.CLIP_QUOTE_MAX_LENGTH)])
        setStatus('fallback-status', text, 'ok')
      } else {
        setStatus('fallback-status', msg('fallbackCopyFailed'), 'error')
      }
    })
  }

  function downloadHtmlFile(html, fileName) {
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    var objectUrl = URL.createObjectURL(blob)
    var anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = fileName
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    setTimeout(function () {
      try {
        URL.revokeObjectURL(objectUrl)
      } catch (e) {
        // ignore
      }
    }, 4000)
  }

  function buildOfflineFromCurrent(bodyHtml) {
    return B.buildOfflineHtml({
      url: page.url,
      title: el('clip-title').value,
      quote: el('clip-quote').value,
      author: author,
      publishedAt: publishedAt,
      bodyHtml: bodyHtml || '',
      lang: document.documentElement.lang || 'zh-CN',
    })
  }

  function handleDownloadHtml() {
    if (!page || page.supported !== true) return
    setStatus('fallback-status', msg('fallbackDownloading'), 'info')
    injectSnapshot(targetTabId, page.url, false).then(function (snap) {
      var built = buildOfflineFromCurrent(snap && typeof snap.html === 'string' ? snap.html : '')
      if (!built.ok) {
        setStatus('fallback-status', msg('fallbackDownloadFailed'), 'error')
        return
      }
      downloadHtmlFile(built.html, built.fileName)
      setStatus('fallback-status', msg('fallbackDownloaded'), 'ok')
    }).catch(function () {
      var built = buildOfflineFromCurrent('')
      if (!built.ok) {
        setStatus('fallback-status', msg('fallbackDownloadFailed'), 'error')
        return
      }
      downloadHtmlFile(built.html, built.fileName)
      setStatus('fallback-status', msg('fallbackDownloaded'), 'ok')
    })
  }

  function readPendingContext() {
    return storageGet('session', ['gnPendingContext']).then(function (data) {
      var pending = data && data.gnPendingContext ? data.gnPendingContext : null
      if (!pending || typeof pending !== 'object') return null
      var createdAt = Number(pending.createdAt)
      if (Number.isFinite(createdAt) && createdAt > 0 && Date.now() - createdAt > PENDING_TTL_MS) {
        return storageRemove('session', ['gnPendingContext']).then(function () { return null })
      }
      return storageRemove('session', ['gnPendingContext']).then(function () { return pending })
    })
  }

  function extractAndRender(tabId, selectionText) {
    return injectExtract(tabId, selectionText).then(function (result) {
      if (!result || result.supported !== true) {
        var reason = result && result.reason
        var key = 'unsupportedGeneric'
        if (reason === 'unsupported_scheme') key = 'unsupportedScheme'
        else if (reason === 'private_host') key = 'unsupportedPrivate'
        renderUnsupported(key)
        return
      }
      renderPage(result)
    }).catch(function () {
      renderUnsupported('unsupportedRestricted')
    })
  }

  function bindEvents() {
    var intentButtons = document.querySelectorAll('.gn-intent-btn')
    for (var i = 0; i < intentButtons.length; i += 1) {
      ;(function (button) {
        button.addEventListener('click', function () {
          handleClip(button.getAttribute('data-intent'))
        })
      })(intentButtons[i])
    }
    el('clip-quote').addEventListener('input', updateQuoteCounter)
    el('bridge-port').addEventListener('input', refreshBridgeUi)
    el('bridge-token').addEventListener('input', refreshBridgeUi)
    el('bridge-save').addEventListener('click', handleBridgeSave)
    el('bridge-test').addEventListener('click', handleBridgeTest)
    el('bridge-clear').addEventListener('click', handleBridgeClear)
    el('copy-package').addEventListener('click', handleCopyPackage)
    el('download-html').addEventListener('click', handleDownloadHtml)
  }

  function init() {
    applyI18n()
    updateQuoteCounter()
    bindEvents()
    loadBridgeConfig().then(function () {
      return readPendingContext()
    }).then(function (pending) {
      if (pending && typeof pending.intent === 'string') pendingIntent = pending.intent
      var selectionText = pending && typeof pending.selectionText === 'string' ? pending.selectionText : ''
      if (pending && typeof pending.tabId === 'number') {
        targetTabId = pending.tabId
        return extractAndRender(pending.tabId, selectionText)
      }
      return queryActiveTab().then(function (tab) {
        if (!tab || typeof tab.id !== 'number') {
          renderUnsupported('unsupportedGeneric')
          return
        }
        targetTabId = tab.id
        return extractAndRender(tab.id, selectionText)
      })
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
