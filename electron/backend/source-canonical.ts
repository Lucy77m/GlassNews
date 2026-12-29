const tracking = /^(?:utm_.*|spm|scm|from|isappinstalled|fbclid|gclid|msclkid|igshid|mc_cid|mc_eid|ref|ref_src|ref_url|share_token|vd_source)$/i

export function canonicalizeArticleUrl(raw: string) {
  const url = new URL(raw.trim())
  url.hash = ''
  if (url.hostname === 'm.thepaper.cn') url.hostname = 'www.thepaper.cn'
  if (url.hostname === 'm.dongqiudi.com') url.hostname = 'www.dongqiudi.com'
  if (url.hostname.endsWith('.m.wikipedia.org')) url.hostname = url.hostname.replace('.m.', '.')
  url.pathname = url.pathname.replace(/\/+$/, '')
  // Preserve the original encoding and order of business parameters.
  url.search = url.search.slice(1).split('&').filter(pair => {
    const key = new URLSearchParams(pair).keys().next().value
    return !key || !tracking.test(key)
  }).join('&')
  return url.href
}
