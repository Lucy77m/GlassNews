/** 在页面内执行的只读对比度度量：可见文字、色点与选中态，背景按层叠合成。必须自包含，才能交给 page.evaluate。 */
export function measureContrast() {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const cache = new Map()
  const rgba = css => {
    if (!cache.has(css)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; cache.set(css, [d[0], d[1], d[2], d[3] / 255]) }
    return cache.get(css)
  }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = c => [0.2126, 0.7152, 0.0722].reduce((s, k, i) => { const x = c[i] / 255; return s + k * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) }, 0) + 0.05
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(Math.max(x, y) / Math.min(x, y) * 100) / 100 }
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
  function backdrop(el) {
    const layers = []; let image = false
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n), c = rgba(s.backgroundColor)
      if (s.backgroundImage !== 'none') image = true
      if (c[3] > 0) layers.push(c)
      if (c[3] >= 0.999) break
    }
    return { color: layers.reverse().reduce((b, l) => over(l, b), [255, 255, 255, 1]), image }
  }
  const opacity = el => { let o = 1; for (let n = el; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o }
  const seen = el => {
    if (!el.checkVisibility({ checkOpacity: true, visibilityProperty: true })) return false
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false
    const hit = document.elementFromPoint(x, y)
    return Boolean(hit && (hit === el || el.contains(hit) || hit.contains(el)))
  }
  const where = el => { const c = (el.closest('[class*="gn-"]') ?? el).getAttribute('class') ?? ''; return el.tagName.toLowerCase() + '.' + (c.match(/gn-[\w-]+/g) ?? []).slice(0, 3).join('.') }
  const text = new Map(), dots = new Map()
  const add = (map, key, value) => { const old = map.get(key); if (old) old.n++; else map.set(key, { ...value, n: 1 }) }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    if (!node.data.trim() || !el || el.closest('svg,option,script,style') || !seen(el)) continue
    const s = getComputedStyle(el), { color: bg, image } = backdrop(el), c = [...rgba(s.color)]; c[3] *= opacity(el)
    const fg = over(c, bg), r = ratio(fg, bg), disabled = Boolean(el.closest(':disabled,[aria-disabled=true]'))
    add(text, [hex(fg), hex(bg), where(el)].join(), { r, fg: hex(fg), bg: hex(bg), size: parseFloat(s.fontSize), weight: s.fontWeight, where: where(el), image, disabled, sample: node.data.trim().slice(0, 18) })
  }
  for (const el of document.querySelectorAll('span,i,div')) {
    const b = el.getBoundingClientRect()
    if (el.childElementCount || el.textContent || b.width > 12 || b.width < 3 || Math.abs(b.width - b.height) > 1 || !seen(el)) continue
    const c = [...rgba(getComputedStyle(el).backgroundColor)]; if (!c[3]) continue
    c[3] *= opacity(el); const { color: bg } = backdrop(el.parentElement), fg = over(c, bg)
    add(dots, hex(fg) + hex(bg), { r: ratio(fg, bg), fg: hex(fg), bg: hex(bg), px: Math.round(b.width * 10) / 10, near: (el.parentElement.textContent || el.parentElement.parentElement.textContent).trim().slice(0, 16) })
  }
  // How far a selected item stands out from its unselected neighbours.
  const selected = []
  for (const el of document.querySelectorAll('[aria-checked=true],[aria-selected=true],[aria-pressed=true],[aria-current]:not([aria-current=false])')) {
    if (!seen(el)) continue
    const group = el.closest('[role=radiogroup],[role=tablist]'), thumb = group?.querySelector(':scope > span[aria-hidden]')
    const base = backdrop((group ?? el.parentElement)).color
    const own = thumb && group.contains(thumb) && !el.closest('[data-glass-host]') ? over(rgba(getComputedStyle(thumb).backgroundColor), base) : backdrop(el).color
    const s = getComputedStyle(el), border = parseFloat(s.borderTopWidth) ? over(rgba(s.borderTopColor), own) : null
    selected.push({ label: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 14), where: where(el), own: hex(own), base: hex(base), r: ratio(own, base), border: border && ratio(border, base), darker: lum(own) < lum(base) })
  }
  const list = map => [...map.values()].sort((a, b) => a.r - b.r)
  return { text: list(text), dots: list(dots), selected }
}
