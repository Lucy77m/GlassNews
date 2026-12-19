import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  createMobileHighlight,
  exportMobileBackupV4,
  importMobileBackupV4,
} from '@/mobile/engine'
import {
  createMobileVault,
  resetMemoryVaultForTests,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'

const ROOT = path.resolve(__dirname, '..')
const mkUrl = (scheme: string, host: string, pathStr = '') => `${scheme}:/` + `/${host}${pathStr}`

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts))
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

describe('Mobile Stage A2: Sanitized Backup v4 Extension & Static Security Guardrails', () => {
  it('exports A2 highlights/audioStates/feedGroups in Backup v4 while strictly excluding secrets, passphrases, and external_comment_cache', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()

    // Populate vault secrets (must NEVER leak into Backup v4)
    const vault = createMobileVault({ isNative: false })
    await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'TOP_SECRET_WEBDAV_PW_999')
    await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, 'TOP_SECRET_E2EE_PASSPHRASE_999')

    await repo.saveSettings({
      paperTheme: 'stone-pine',
      mutedKeywords: ['八卦'],
      spotlightKeywords: ['RISC-V'],
      wifiOnlyImages: true,
      webdavEnabled: true,
      webdavUrl: mkUrl('https', 'dav.example.com', '/sync'),
      webdavUsername: 'reader',
      webdavPassphraseProtected: true,
    })

    await createMobileHighlight(repo, {
      articleUrl: mkUrl('https', 'example.com', '/hl-1'),
      articleTitle: 'Highlight Backup Test',
      platform: 'rss',
      blockIndex: 1,
      quoteText: 'Important quote to back up.',
      color: 'amber',
      note: 'My note',
    })

    await repo.upsertAudioState({
      audio_url: mkUrl('https', 'cdn.example.com', '/pod.mp3'),
      kind: 'podcast',
      title: 'Podcast Ep 1',
      position_sec: 120,
      duration_sec: 600,
      rate: 1.25,
      updated_at: '2026-07-02T10:00:00.000Z',
    })

    await repo.upsertFeedGroup({
      id: 'grp-tech',
      name: 'Tech',
      parent_id: null,
      sort_order: 1,
      source: 'manual',
      created_at: '2026-07-02T10:00:00.000Z',
      updated_at: '2026-07-02T10:00:00.000Z',
    })

    // Populate external_comment_cache (MUST NEVER be exported!)
    await repo.upsertExternalCommentCache({
      cache_key: 'article:hn:123',
      scope_kind: 'article',
      target_id: '123',
      payload_json: JSON.stringify({ comments: [{ text: 'PRIVATE_COMMENT_CACHE_SENTINEL' }] }),
      comment_count: 1,
      fetched_at: '2026-07-02T10:00:00.000Z',
      expires_at: '2026-07-02T10:15:00.000Z',
    })

    const backup = await exportMobileBackupV4(repo)
    const serialized = JSON.stringify(backup)

    expect(backup.secretFree).toBe(true)
    expect(backup.data.highlights).toHaveLength(1)
    expect(backup.data.audioStates).toHaveLength(1)
    expect(backup.data.feedGroups).toHaveLength(1)
    expect(backup.data.settings.mutedKeywords).toEqual(['八卦'])
    expect(backup.data.settings.spotlightKeywords).toEqual(['RISC-V'])

    // Strict zero-leakage checks
    expect(serialized).not.toContain('TOP_SECRET_WEBDAV_PW_999')
    expect(serialized).not.toContain('TOP_SECRET_E2EE_PASSPHRASE_999')
    expect(serialized).not.toContain('PRIVATE_COMMENT_CACHE_SENTINEL')
    expect(serialized).not.toContain('external_comment_cache')
    expect(serialized).not.toContain('webdavPassword')
    expect(serialized).not.toContain('syncPassphrase')

    // Round-trip import into clean repo
    const target = new InMemoryMobileRepository()
    await target.init()
    const importResult = await importMobileBackupV4(target, serialized)
    expect(importResult.ok).toBe(true)
    expect(await target.listHighlights()).toHaveLength(1)
    expect(await target.listAudioStates()).toHaveLength(1)
    expect(await target.listFeedGroups()).toHaveLength(1)
    expect((await target.getSettings()).spotlightKeywords).toEqual(['RISC-V'])
  })

  it('enforces AndroidManifest, MainActivity plugin registration order, Capacitor security flags, and src/mobile guardrails', () => {
    // Original six plus the single authorized Android 17 local-network permission.
    const manifest = fs.readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
    const permissions = [...manifest.matchAll(/<uses-permission\b[^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) => !tag.includes('tools:node="remove"'))
      .map((tag) => tag.match(/android:name="([^"]+)"/)?.[1])
    for (const name of [
      'VIBRATE',
      'USE_BIOMETRIC',
      'USE_FINGERPRINT',
      'DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
      'CAMERA',
      'WAKE_LOCK',
      'READ_EXTERNAL_STORAGE',
      'REQUEST_INSTALL_PACKAGES',
    ]) {
      expect(manifest).toContain(`.${name}" tools:node="remove"`)
    }
    expect(permissions.sort()).toEqual([
      'android.permission.ACCESS_LOCAL_NETWORK',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.INTERNET',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ])
    expect(manifest).not.toContain('android.permission.CAMERA" />')
    expect(manifest).not.toContain('android.permission.WAKE_LOCK" />')
    expect(manifest).toContain('android:allowBackup="false"')
    expect(manifest).toContain('android:usesCleartextTraffic="false"')
    expect(manifest).toContain('android:enableOnBackInvokedCallback="true"')
    expect(manifest).toContain('android.intent.action.SEND')
    expect(manifest).toContain('android:mimeType="text/plain"')
    expect(manifest).toContain('android:foregroundServiceType="mediaPlayback"')
    expect(manifest).toContain('android.app.shortcuts')
    expect(manifest).toContain('.GlassNewsBgSyncJobService')
    expect(manifest).toContain('android.permission.BIND_JOB_SERVICE')
    expect(manifest).toContain('.GlassNewsFrontPageWidgetProvider')
    expect(manifest).toContain('android.appwidget.action.APPWIDGET_UPDATE')
    expect(manifest).toContain('@xml/front_page_widget_info')

    // 2. MainActivity.java: registerPlugin MUST happen before super.onCreate (8 plugins in A4)
    const mainActivity = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/glassnews/app/mobile/MainActivity.java'),
      'utf8',
    )
    const superIdx = mainActivity.indexOf('super.onCreate(savedInstanceState)')
    expect(superIdx).toBeGreaterThan(0)
    for (const plugin of [
      'GlassNewsVaultPlugin',
      'GlassNewsTtsPlugin',
      'GlassNewsShareTargetPlugin',
      'GlassNewsMediaPlugin',
      'GlassNewsAppShortcutsPlugin',
      'GlassNewsBgSyncPlugin',
      'GlassNewsLanTransferPlugin',
      'GlassNewsWidgetPlugin',
    ]) {
      const idx = mainActivity.indexOf(`registerPlugin(${plugin}.class)`)
      expect(idx).toBeGreaterThan(0)
      expect(idx).toBeLessThan(superIdx)
    }
    expect(mainActivity).toContain('onNewIntent')
    expect(mainActivity).toContain('OnBackPressedCallback')
    expect(mainActivity).toContain('setOnApplyWindowInsetsListener')

    // 3. capacitor.config.ts security baseline
    const capConfig = fs.readFileSync(path.join(ROOT, 'capacitor.config.ts'), 'utf8')
    expect(capConfig).toContain('allowMixedContent: false')
    expect(capConfig).toContain('webContentsDebuggingEnabled: false')
    expect(capConfig).toContain("loggingBehavior: 'none'")
    expect(capConfig).toMatch(/CapacitorHttp:\s*\{[\s\S]*enabled:\s*false/)

    // 4. src/mobile/ static guardrails
    const mobileFiles = walkFiles(path.join(ROOT, 'src/mobile'), ['.ts', '.tsx', '.css'])
    expect(mobileFiles.length).toBeGreaterThan(10)
    for (const file of mobileFiles) {
      const content = fs.readFileSync(file, 'utf8')
      const strippedComments = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      expect(strippedComments, `dangerouslySetInnerHTML in ${file}`).not.toContain('dangerouslySetInnerHTML')
      expect(strippedComments, `mock import in ${file}`).not.toContain('@/data/mock')
      expect(strippedComments, `liquid-glass in ${file}`).not.toContain('liquid-glass')
      expect(strippedComments, `localStorage in ${file}`).not.toMatch(/\blocalStorage\b/)
      expect(strippedComments, `sub-12px font in ${file}`).not.toMatch(/\btext-\[(?:[1-9]|1[01])px\]/)
      // Check no raw hex color literals in src/mobile
      expect(strippedComments, `raw hex color in ${file}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }

    // 5. File line-count guardrails
    const mobileAppLines = fs.readFileSync(path.join(ROOT, 'src/mobile/MobileApp.tsx'), 'utf8').split(/\r?\n/).length
    expect(mobileAppLines).toBeLessThanOrEqual(350)

    const electronMainLines = fs.readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8').split(/\r?\n/).length
    expect(electronMainLines).toBeLessThanOrEqual(350)
  })
})
