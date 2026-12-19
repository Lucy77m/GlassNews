import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GLASSNEWS_REPOSITORY_WEB_URL } from '../../src/contracts/release-repository'

const read = (file: string) => readFileSync(file, 'utf8')
const pkg = JSON.parse(read('package.json'))
const nativeDir = 'android/app/src/main/java/com/glassnews/app/mobile'
const native = read(nativeDir + '/GlassNewsAppShortcutsPlugin.java')
const android = read('android/app/build.gradle')

describe('W4 external browser request is fixed, browser-only and independent of user data', () => {
  it('uses the same public issue destination as shared release configuration', () => {
    expect(pkg.bugs.url).toBe(GLASSNEWS_REPOSITORY_WEB_URL + '/issues')
    const issues = new URL(pkg.bugs.url)
    expect([issues.protocol, issues.hostname, issues.search, issues.hash]).toEqual(['https:', 'github.com', '', ''])
    expect(android).toContain("rootProject.file('../package.json')).bugs?.url")
    expect(android).toContain("'glassnews_feedback_issues_url', feedbackIssuesUrl")
    expect(native).not.toContain(pkg.bugs.url)
  })

  it('uses Android external browser selector and never includes arbitrary URLs or diagnostic data', () => {
    const entry = native.split('void reportFeedback(PluginCall call)')[1]?.split('void consumePendingAction')[0] ?? ''
    expect(entry).toContain('MobileFeedbackFlow.run(() -> copyDiagnostic(activity)')
    expect(entry).toContain('activity.startActivity(issuesBrowserIntent(activity))')
    expect(entry).toContain('ClipData.newPlainText("GlassNews", diagnostic)')
    expect(entry).toContain('new Intent(Intent.ACTION_VIEW, issues)')
    expect(entry).toContain('new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER)')
    expect(entry).not.toMatch(/putExtra|setClipData|call\.get(?:String|Data)|Build\.(?:MODEL|DEVICE)|getPrimaryClip|Browser\.open/)
    const manifest = read('android/app/src/main/AndroidManifest.xml')
    expect(manifest).not.toMatch(/QUERY_ALL_PACKAGES|<queries/)
  })
})
