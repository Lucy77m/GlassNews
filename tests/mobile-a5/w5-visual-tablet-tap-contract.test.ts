import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const main = readFileSync('android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileVisualMatrixTest.java', 'utf8')
const probe = readFileSync('android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileTabletPaperProbe.java', 'utf8')
const install = /static final String INSTALL = """\s*([\s\S]*?)\s*""";/.exec(probe)?.[1]
if (!install) throw new Error('The tablet test must provide its bounded in-app probe')

class ElementFixture {
  dataset: Record<string, string>
  attributes: Record<string, string> = {}
  constructor(id: string) {
    this.dataset = { testid: id, paper: 'studio-white' }
  }
  private scope = { querySelector: () => ({ getAttribute: () => 'false' }) }
  closest(selector: string) { return selector === '.gn-mobile-card' ? this.scope : this }
  contains(other: unknown) { return other === this }
  getAttribute(name: string) { return this.attributes[name] ?? null }
  getBoundingClientRect() { return { x: 100, y: 150, width: 80, height: 50 } }
}

function mockDom() {
  const paper = new ElementFixture('paper-theme-ivory-carbon')
  paper.attributes['aria-pressed'] = 'false'
  const outside = new ElementFixture('mobile-a5-feedback')
  const unknown = new ElementFixture('never-log-this-free-text')
  const handlers = new Map<string, (event: object) => void>()
  const window = {
    addEventListener: (n: string, f: (event: object) => void, options: { capture: boolean; passive: boolean }) => {
      expect(options).toMatchObject({ capture: true, passive: false })
      handlers.set(n, f)
    },
    removeEventListener: (n: string, f: unknown, capture: boolean) => {
      expect(capture).toBe(true)
      expect(handlers.get(n)).toBe(f)
      handlers.delete(n)
    },
    __gnA5TabletPaperProbe: undefined as undefined | { read: () => Record<string, unknown>; dispose: () => void },
  }
  delete window.__gnA5TabletPaperProbe
  const doc = {
    querySelector: (q: string) => q.includes('adaptive-list-pane') ? {
      contains: (node: object) => node === paper, scrollLeft: 0, scrollTop: 700,
    } : q.includes('paper-theme-ivory-carbon') ? paper : null,
    querySelectorAll: () => [paper],
    documentElement: paper,
    elementFromPoint: () => paper,
    visibilityState: 'visible',
  }
  expect(runInNewContext(install!, { window, document: doc, Element: ElementFixture, innerWidth: 1280, innerHeight: 780, devicePixelRatio: 2,
    getComputedStyle: () => ({ getPropertyValue: () => '#f3f4f6' }) })).toBe(true)
  function emit(type: string, target: ElementFixture, isTrusted: boolean) {
    let stopped = false
    let prevented = false
    handlers.get(type)!({ type, target, isTrusted, clientX: 140, clientY: 175, pointerType: 'touch',
      stopImmediatePropagation: () => { stopped = true },
      preventDefault: () => { prevented = true },
    })
    return { stopped, prevented }
  }
  const snapshot = (window as { __gnA5TabletPaperProbe?: { read: () => Record<string, unknown>; dispose: () => void } }).__gnA5TabletPaperProbe
  if (!snapshot) throw new Error('Missing in-memory tablet diagnostics')
  return { paper, outside, unknown, handlers, emit, probe: snapshot }
}

describe('tablet paper probe; synthetic event fixture, never an Android result', () => {
  it('keeps one real Android tap, waits in the original gate for stable DOM and native coordinates, then readdresses its hit', () => {
    const tap = main.slice(main.indexOf('private void tap(String selector)'), main.indexOf('private void touch(long down'))
    expect(tap).toContain('before.toString().equals(measured.toString())')
    expect(tap).toContain('sameWindow(previousWindow, now)')
    expect(tap).toContain('touchGeometry(selector, false)')
    expect(tap).toContain('elementFromPoint(x,y)')
    expect(tap).toContain('Math.abs(center.getDouble("visualScale") - 1) <= 0.01')
    expect(tap.match(/touch\(down,[^\n]*MotionEvent\.ACTION_DOWN/g)).toHaveLength(1)
    expect(tap.match(/touch\(down,[^\n]*MotionEvent\.ACTION_UP/g)).toHaveLength(1)
    expect(tap).not.toMatch(/\.click\(|dispatchEvent\(|setTheme/)
    expect(main).toContain('arguments.getString("a5TabletPaperProbe", "0")')
    expect(main).toContain('proof.getInt("trustedClicks") == 1 && proof.getInt("blocked") == 0')
    expect(main).toContain('SystemClock.uptimeMillis() + 18_000')
  })

  it('allows the exact trusted target through normally, but stops wrong/untrusted controls only while armed', () => {
    const m = mockDom()
    expect(m.emit('pointerdown', m.paper, true)).toEqual({ stopped: false, prevented: false })
    expect(m.emit('click', m.paper, true)).toEqual({ stopped: false, prevented: false })
    expect(m.emit('click', m.outside, true)).toEqual({ stopped: true, prevented: true })
    expect(m.emit('click', m.paper, false)).toEqual({ stopped: true, prevented: true })
    expect(m.emit('click', m.unknown, true)).toEqual({ stopped: true, prevented: true })
    const report = m.probe.read()
    expect(report).toMatchObject({ targetCount: 1, ariaPressed: 'false', currentPaper: 'studio-white',
      followSystemDark: 'false', listY: 700, trustedClicks: 1, blocked: 3, dropped: 0 })
    expect(report.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: 'mobile-a5-feedback', allowed: false }),
      expect.objectContaining({ target: 'paper-theme-ivory-carbon', allowed: false, trusted: false }),
      expect.objectContaining({ target: 'otherControl', allowed: false }),
    ]))
    expect(JSON.stringify(report)).not.toContain('never-log-this-free-text')
    m.probe.dispose()
    expect(m.handlers.size).toBe(0)
  })
})
