export function measure() {
  const visible = el => {
    const r = el.getBoundingClientRect()
    return r.width && r.height && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth &&
      r.right > 0 && el.checkVisibility({ checkOpacity: true, visibilityProperty: true })
  }
  const controls = 'button,a[href],input,select,[role=tab],[role=radio]'
  const top = el => el && visible(el) ? el.getBoundingClientRect().top : null
  function column(name, content) {
    const root = document.querySelector('[data-workspace-' + name + ']')
    const start = top(root?.querySelector(content))
    if (start === null) return { rows: null, start }
    const centers = []
    for (const item of root.querySelectorAll(controls)) {
      const rect = item.getBoundingClientRect()
      if (!visible(item) || rect.bottom > start + 1) continue
      const y = rect.top + rect.height / 2
      if (!centers.some(c => Math.abs(c - y) < 9)) centers.push(y)
    }
    return { rows: centers.length, start }
  }
  const main = column('main', '[data-reader-body]')
  const rail = column('rail', '[data-pulse-key-row],.gn-feed-row')
  const hosts = [...document.querySelectorAll('[data-glass-host]')].filter(visible)
  return {
    width: innerWidth, height: innerHeight, paper: document.documentElement.dataset.paper,
    chromeRows: { main: main.rows, rail: rail.rows }, railFirstItemTop: rail.start,
    bodyFirstParagraphTop: top(document.querySelector('[data-reader-body] [data-block-index="0"]')),
    glassHosts: hosts.length,
    singleItemGlassCapsules: hosts.filter(h => [h, ...h.querySelectorAll(controls)]
      .filter(el => el.matches(controls) && visible(el)).length === 1).length,
    horizontalOverflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
}
