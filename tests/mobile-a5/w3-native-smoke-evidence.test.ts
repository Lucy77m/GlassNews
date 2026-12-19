import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const base='android/app/src/'
const smoke=readFileSync(base+'androidTest/java/com/glassnews/app/mobile/GlassNewsMobileSmokeTest.java','utf8')
it('cannot call a blank WebView ready: the instrumented assertion requires local URL and rendered app DOM',()=>{
  expect(smoke).toContain('"localhost".equalsIgnoreCase(localPage.getHost())')
  expect(smoke).toContain("document.getElementById('root')")
  expect(smoke).toContain('getBoundingClientRect()')
  expect(smoke).toMatch(/assertTrue\("[^"]*local WebView origin", renderedLocalPage\)/)
})
it('uses the real widget provider and asserts applied story + empty states in an actual View',()=>{
  expect(smoke).toMatch(/buildRemoteViews\(context, snapshot\)\.apply\(context, host\)/)
  expect(smoke).toMatch(/buildRemoteViews\(context, null\)\.apply\(context, host\)/)
  expect(smoke).toContain('assertEquals("A5 fixture headline", renderedTitle[0])')
  const layout=readFileSync(base+'main/res/layout/widget_front_page.xml','utf8')
  expect(layout).not.toMatch(/<(?:View|Space)(?:\s|>)/)
  expect(layout).toMatch(/<TextView\s+android:importantForAccessibility="no"/)
})
