/** 在页面内执行的只读度量，口径对应 docs/design/r39/acceptance.md 的 B 组。必须自包含，才能交给 page.evaluate。 */
export function measureR39() {
  const CONTROLS = 'button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=radio],[role=switch]'
  const round = value => Math.round(value * 100) / 100
  // 可见矩形：与视口和所有裁切祖先求交，滚动区外的预渲染行不算。
  function visibleBox(el) {
    if (!el.checkVisibility({ checkOpacity: true, visibilityProperty: true })) return null
    const own = el.getBoundingClientRect()
    const box = { left: Math.max(0, own.left), top: Math.max(0, own.top), right: Math.min(innerWidth, own.right), bottom: Math.min(innerHeight, own.bottom) }
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const clip = node.getBoundingClientRect()
      box.left = Math.max(box.left, clip.left); box.top = Math.max(box.top, clip.top)
      box.right = Math.min(box.right, clip.right); box.bottom = Math.min(box.bottom, clip.bottom)
    }
    return box.right - box.left > 1 && box.bottom - box.top > 1 ? box : null
  }
  const controls = root => [...(root ?? document).querySelectorAll(CONTROLS)].filter(el => visibleBox(el))

  // B7：按可见文字统计计算后字号；品牌字样与文章正文除外。
  function fonts(root) {
    const sizes = {}
    if (!root) return null
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      if (!node.data.trim() || !el || el.closest('[data-brand-mark],.gn-wordmark,[data-reader-body],svg,option') || !visibleBox(el)) continue
      const size = round(parseFloat(getComputedStyle(el).fontSize))
      sizes[size] = (sizes[size] ?? 0) + 1
    }
    return sizes
  }

  const main = document.querySelector('[data-workspace-main]')
  const rail = document.querySelector('[data-workspace-rail]')

  // B3–B5：完整可见的话题数和行高，量法沿用 R31。
  function list() {
    const key = document.querySelector('[data-pulse-key-rail]')
    const rows = [...document.querySelectorAll('[data-pulse-key-row]')]
    if (!key || !rows.length || !visibleBox(key)) return null
    const view = key.parentElement.getBoundingClientRect()
    const shown = rows.filter(row => { const box = row.getBoundingClientRect(); return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5 })
    const heights = { oneLine: [], twoLine: [] }
    let twoLine = 0
    for (const row of shown) {
      const title = row.querySelector('[data-list-title]')
      const lines = Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight))
      if (lines > 1) twoLine++
      heights[lines > 1 ? 'twoLine' : 'oneLine'].push(round((row.closest('[data-virtual-row]') ?? row).getBoundingClientRect().height))
    }
    const range = values => values.length ? [Math.min(...values), Math.max(...values)] : null
    return {
      firstRowTop: round(rows[0].getBoundingClientRect().top), complete: shown.length, twoLine,
      rowHeight: { oneLine: range(heights.oneLine), twoLine: range(heights.twoLine) },
      newBadges: shown.filter(row => /新上榜/.test(row.textContent)).length,
    }
  }

  // B9：窗口按钮与任何其他可点元素或可见文字相交。
  function windowControls() {
    const cluster = document.querySelector('[data-testid="window-controls-cluster"]')
    if (!cluster) return null
    const own = cluster.getBoundingClientRect()
    const hit = box => box.left < own.right - 0.5 && box.right > own.left + 0.5 && box.top < own.bottom - 0.5 && box.bottom > own.top + 0.5
    const overlaps = []
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-testid="window-controls"]')) continue
      const text = [...el.childNodes].some(node => node.nodeType === 3 && node.data.trim())
      if (!text && !el.matches(CONTROLS)) continue
      const box = visibleBox(el)
      if (box && hit(box)) overlaps.push((el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40))
    }
    const shell = document.querySelector('.gn-desktop-shell')?.getBoundingClientRect()
    return { overlaps, left: round(own.left), shellLeft: shell && round(shell.left), shellRight: shell && round(shell.right) }
  }

  const reports = [...document.querySelectorAll('[data-report-source-id]')]
  const firstReport = reports.find(el => el.checkVisibility())?.firstElementChild
  const scrollers = [...document.querySelectorAll('[data-workspace-main] *,[data-workspace-rail] *')]
    .filter(el => el.scrollWidth - el.clientWidth > 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && visibleBox(el))
  const mainFonts = fonts(main), railFonts = fonts(rail), allFonts = fonts(document.body)
  const total = Object.values(allFonts).reduce((sum, count) => sum + count, 0)
  return {
    width: innerWidth, height: innerHeight, paper: document.documentElement.dataset.paper,
    firstReportTitleTop: firstReport ? round(firstReport.getBoundingClientRect().top) : null,
    list: list(),
    controls: { page: controls().length, main: main && controls(main).length, rail: rail && controls(rail).length },
    fonts: { main: mainFonts, rail: railFonts, share12: total ? round((allFonts[12] ?? 0) / total) : null, texts: total },
    overflow: {
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main: main ? Math.max(0, main.scrollWidth - main.clientWidth) : null, rail: rail ? Math.max(0, rail.scrollWidth - rail.clientWidth) : null,
      scrollers: scrollers.map(el => ({ label: el.getAttribute('aria-label') || el.className.toString().slice(0, 60), by: el.scrollWidth - el.clientWidth })),
    },
    windowControls: windowControls(),
    glassHosts: [...document.querySelectorAll('[data-glass-host]')].filter(visibleBox).length,
  }
}
