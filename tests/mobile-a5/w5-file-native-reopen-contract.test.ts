import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  'android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileFileInteropTest.java',
  'utf8',
)
const stage = source.slice(
  source.indexOf('enter(Phase.NATIVE_ACTIVITY_REOPEN);'),
  source.indexOf('enter(Phase.FOREGROUND_NATIVE_EXPORT);'),
)
const helper = /private JSONObject recreateNativeActivity\(\) throws Exception \{([\s\S]*?)\n    \}/.exec(source)?.[1] ?? ''

describe('W5 real Android Activity recreation contract (static, no Android launch)', () => {
  it('keeps the same task and process and positively observes a different native Activity and WebView', () => {
    expect(helper.match(/\bprevious\.recreate\(\);/g)).toHaveLength(1)
    expect(helper).toContain('Stage.DESTROYED')
    expect(helper).toContain('previous.isDestroyed()')
    expect(helper).toContain('getActivitiesInStage(Stage.RESUMED)')
    expect(helper).toContain('item == previous')
    expect(helper).toContain('item.hasWindowFocus()')
    expect(helper).toContain('item.getTaskId()')
    expect(helper).toContain('Process.myPid()')
    expect(helper).toContain('previous.getApplication()')
    expect(helper).toContain('current == previousWeb')
    expect(helper).toContain('local(current.getUrl())')
    expect(helper.match(/\bassertOffline\(\);/g)?.length).toBeGreaterThanOrEqual(2)
    expect(helper).not.toMatch(/\.finish\(|startActivity|setContentView|loadUrl|evaluateJavascript/)
    expect(source).not.toMatch(/previous::finish|finishAndRemoveTask|closeActivity\(\);/)
  })

  it('keeps the original stage, original integrity checks and real foreground export in order', () => {
    expect(stage).toMatch(/recreateNativeActivity\(\);\s+settings\(\);\s+assertNativeStore\(\);\s+checkLibrary\(ALL_TITLES\);\s+record\(phase, 3\);/)
    expect(source).toContain('.put("nativeActivityReopen", nativeReopen)')
    expect(source).toContain('byte[] mobile = exportBackup();')
    expect(source).toContain('assertBookmarks(payload.getJSONObject("data").getJSONArray("bookmarks"), ALL_TITLES);')
    expect(source).toContain('enter(Phase.RECEIPT_SEAL);')
    expect(source).toContain('A5_FILE_INTEROP_PASS:')
  })

  it('does not replace the independent process-death acceptance with an Activity-only claim', () => {
    const recovery = readFileSync(
      'android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileLifecycleTest.java',
      'utf8',
    )
    expect(recovery).toContain('assertNotEquals("Recovery requires a new process", Integer.parseInt(previous), Process.myPid());')
    expect(recovery).toContain('keywordVisible(syntheticKeyword(runId))')
    expect(source).toContain('process death, or desktop import proven in this Android receipt.')
  })
})
