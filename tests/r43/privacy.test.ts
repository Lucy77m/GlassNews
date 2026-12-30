import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.2', getLocale: () => 'zh-CN' },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { saveGitHubTrack } from '../../electron/backend/github-storage'
import { sanitizeSettingsForBackup, stripSecretsDeep } from '../../electron/backup-sanitize'
import { buildFullWorkspaceBackup, validateBackupPayload } from '../../electron/backup-service'
import { createFileLogger, redactSensitiveText } from '../../electron/logger'
import { redactSecretText } from '../../electron/secret-text'
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/settings/defaults'
import { NOW, openWorkbench } from './fixtures'

/** Made-up markers. None of them is or resembles a working credential. */
const SHORT = 'zq9'
const SPACED = 'violet kettle marsh'
const SHAPED = 'ghp_SENTINELSENTINEL0001'

beforeEach(() => { stub.root = mkdtempSync(join(tmpdir(), 'gn-r43-privacy-')) })
afterEach(() => { rmSync(stub.root, { recursive: true, force: true }) })

describe('R43-09 no marker survives in a backup or a log', () => {
  it.each([
    ['JSON field', JSON.stringify({ password: SPACED, nested: { api_key: SHORT } })],
    ['quoted value', `password: "${SPACED}" token='${SPACED}'`],
    ['short assignment', `secret=${SHORT} password: ${SHORT}`],
    ['JSON inside text', `body {\\"password\\":\\"${SPACED}\\"} end`],
    ['authorization header', `Authorization: Basic ${SHORT}`],
    ['address with a login', `proxy http://${SHORT}:${SHORT}@example.com:8080 failed`],
    ['credential shape', `note ${SHAPED}`],
  ])('%s', (_label, input) => {
    for (const output of [redactSecretText(input), redactSensitiveText(input)]) {
      for (const marker of [SHORT, SPACED, 'kettle', 'marsh', SHAPED]) expect(output).not.toContain(marker)
    }
  })

  it.each([
    '今天看了三篇关于密码学的文章，重点是第 2 篇。',
    'The secret of good notes: write less. Budget 6000 tokens, page 12.',
    '密码：放在保险箱里了',
    '{"title":"正常标题","tags":["a","b"],"count":3}',
    '[待办] 复习 token 的概念',
  ])('leaves ordinary text as written: %s', (text) => {
    expect(redactSecretText(text)).toBe(text)
  })

  it('keeps JSON valid and measurements intact', () => {
    const cleaned = JSON.parse(redactSecretText(JSON.stringify({ tokenBudget: 6000, tokensUsed: 12, hasTokenConfigured: true, accessToken: 'a "b" c', empty: { token: '' } })))
    expect(cleaned).toEqual({ tokenBudget: 6000, tokensUsed: 12, hasTokenConfigured: true, accessToken: '[REDACTED]', empty: { token: '' } })
  })

  it('cleans every text column people can type into, in the final file', () => {
    const db = openWorkbench()
    try {
      const secretNote = `正常备注 password="${SPACED}" ${SHAPED}`
      saveGitHubTrack(db, { name: 'owner/repo', description: `d ${SHAPED}`, stars: 1 }, ['标签', SHAPED], secretNote)
      db.exec(`INSERT INTO feeds (id, url, title, enabled) VALUES ('f', 'https://example.com/rss', 'Feed ${SHAPED}', 1)`)
      db.prepare(`INSERT INTO topic_dossiers (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
        VALUES ('d', ?, ?, 'wechat', 'inbox', ?, ?, ?, ?)`).run(secretNote, secretNote, JSON.stringify([SHAPED]), secretNote, NOW, NOW)
      db.prepare(`INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, block_index, start_offset, end_offset,
        quote_text, prefix_text, suffix_text, color, note, category, created_at, updated_at)
        VALUES ('h', 'https://example.com/a', 'https://example.com/a', ?, 'rss', 0, 0, 1, ?, ?, ?, 'amber', ?, 'quote', ?, ?)`)
        .run(SHAPED, SHAPED, SHAPED, SHAPED, secretNote, NOW, NOW)
      db.prepare('INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)').run(JSON.stringify({
        version: 1, savedArticles: [{ id: 'a', url: 'https://example.com/a', title: 'The secret: Hidden rivers', note: secretNote }],
      }), NOW)
      const backup = buildFullWorkspaceBackup(db)
      const text = JSON.stringify(backup)
      for (const marker of ['violet', 'kettle', 'marsh', SHAPED]) expect(text).not.toContain(marker)
      expect(backup.secretFree).toBe(true)
      expect(backup.data.githubTrackedRepos[0].note).toContain('正常备注')
      const [saved] = backup.data.workspace!.savedArticles as Array<{ title: string; note: string }>
      expect(saved.title).toBe('The secret: Hidden rivers')
      expect(saved.note).toContain('正常备注')
      expect(validateBackupPayload(JSON.parse(text)).ok).toBe(true)
    } finally { db.close() }
  })

  it('writes no marker to the log, whatever the shape of the details', () => {
    const logFilePath = join(stub.root, 'main.log')
    const logger = createFileLogger({ logFilePath })
    const circular: Record<string, unknown> = { password: SHORT }
    circular.self = circular
    logger.warn('structured', { password: SPACED, list: [{ apiKey: SHORT }], at: new Date(NOW), tokenBudget: 4000 })
    logger.warn('circular', circular)
    logger.error('failure', new Error(`request failed password="${SPACED}"`))
    logger.info(`Cookie: ${SPACED}`)
    const text = readFileSync(logFilePath, 'utf8')
    for (const marker of [SHORT, 'violet', 'kettle', 'marsh']) expect(text).not.toContain(marker)
    expect(text).toContain(NOW)
    expect(text).toContain('"tokenBudget":4000')
  })

  it('sends the simulation debug stack through the same rules', () => {
    const source = readFileSync('electron/backend/swarm-runner.ts', 'utf8')
    expect(source.match(/console\.error\([^\r\n]+/g)).toEqual(["console.error('[swarm]', redactSecretText(error.stack ?? error.message))"])
  })
})

describe('R43-16 the five model budgets survive, nothing else with "token" in its name does', () => {
  const budgets = {
    swarmTokenBudget: 20000, interviewTokenBudget: 8000, dossierTokenBudget: 9000, copilotTokenBudget: 7000, commentSynthesisTokenBudget: 5000,
  }

  it('through a whole export and back into the app settings', () => {
    writeFileSync(join(stub.root, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, byok: { ...DEFAULT_SETTINGS.byok, ...budgets } }))
    const db = openWorkbench()
    try {
      const file = JSON.parse(JSON.stringify(buildFullWorkspaceBackup(db)))
      const read = validateBackupPayload(file)
      if (!read.ok) throw new Error(read.error)
      expect(sanitizeSettings(read.backup.data.settings).byok).toMatchObject(budgets)
    } finally { db.close() }
  })

  it.each([
    ['text', { swarmTokenBudget: '20000' }], ['too large', { dossierTokenBudget: 32001 }], ['too small', { copilotTokenBudget: 999 }],
    ['not a whole number', { swarmTokenBudget: 4000.5 }], ['not an offered size', { interviewTokenBudget: 5000 }], ['other names', { accessToken: 5000, sessionTokenBudget: 5000 }],
  ])('drops %s', (_label, byok) => {
    expect(sanitizeSettingsForBackup({ byok })).toEqual({ byok: {} })
  })

  it('only at that exact place', () => {
    expect(sanitizeSettingsForBackup({ other: { byok: budgets }, swarmTokenBudget: 20000 })).toEqual({ other: { byok: {} } })
    expect(stripSecretsDeep({ byok: budgets })).toEqual({ byok: {} })
  })
})
