import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')
describe('A5 N08: committed browser regressions must actually run each advertised scenario', () => {
  it('requires the podcast, queue and sleep timer in its audio fixture rather than branching on presence', () => {
    const flow = read('e2e/mobile-a4.spec.ts').split('async function runReaderMicroTools')[1]!.split('async function runSearchScopes')[0]!
    expect(flow).not.toMatch(/if\s*\([^\n]*(podcastBtn|reader-podcast-btn)/)
    expect(flow).toContain('expect(podcastBtn).toBeVisible()')
    expect(flow).toContain("getByTestId('sleep-timer-15').click()")
    expect(flow).toContain("getByTestId('audio-sleep-remaining')).toHaveCount(0)")
  })
  it('does not ignore all browser resource errors, including missing local assets', () => {
    for (const file of ['e2e/mobile-a3.spec.ts','e2e/mobile-a4.spec.ts']) {
      expect(read(file)).not.toMatch(/if \(\/Failed to load resource\/i\.test\(text\)[^\n]+return/)
    }
  })
  it('only tolerates a 503 that its own loopback route actually fulfilled; the rumor entry cannot silently skip', () => {
    const flow = read('e2e/mobile-a3.spec.ts')
    expect(flow).toContain('injected503.has(source)')
    expect(flow).toContain('injected503.add(route.request().url())')
    expect(flow).toContain("url.origin === runOrigin && url.pathname === '/__gn_test_fetch'")
    expect(flow).toContain("expect(rumorBtn).toBeVisible()")
    expect(flow).not.toContain('if ((await rumorBtn.count())')
  })
  it('never accepts an old Vite process as the tested app', () => {
    const config = read('playwright.mobile.config.ts')
    expect(config).toContain('reuseExistingServer: false')
    expect(config).toContain('mobile-verify-server')
    expect(config).toContain('mobileE2eStamp')
  })
})
