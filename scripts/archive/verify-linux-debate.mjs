/**
 * Real multi-perspective debate UI with an isolated profile and a localhost-only
 * synthetic Ollama response. Run under X11/Wayland as an ordinary user:
 * GLASSNEWS_TEST_EXE=/opt/GlassNews/glassnews xvfb-run -a node scripts/archive/verify-linux-debate.mjs
 */
import { _electron as electron, expect as testExpect } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const scale = process.argv.includes('--slow-host') ? 3 : 1
const expect = testExpect.configure({ timeout: 12_000 * scale })
const executablePath = resolve(process.env.GLASSNEWS_TEST_EXE || 'release/linux-unpacked/glassnews')
const output = resolve(process.env.GLASSNEWS_TEST_REPORT || 'artifacts/reports/linux-debate.json')
const profile = mkdtempSync(join(tmpdir(), 'gn-linux-debate-'))
const topicText = 'R3 研判验收 · 测试样例 · 芯片换代与延迟复算'
const sourceUrl = 'https://example.test/gn-debate-fixture'
const evidence = '本地夹具发言：原始材料要求重复测量，不能从单次采样外推。'
const rejected = '此越界发言不得进入研判正文'
const report = { mode: 'packaged Linux UI; synthetic localhost Ollama; no API keys', checks: [], calls: 0, errors: [] }
let invalidCitation = false
let payloadValid = true
let sourceId
let topicId
let app
let page

const server = createServer(async (req, res) => {
  try {
    if (req.url !== '/api/chat' || req.method !== 'POST') { res.writeHead(404).end(); return }
    report.calls++
    let body = ''
    for await (const part of req) body += part
    const parsed = JSON.parse(body)
    const prompt = parsed.messages?.[0]?.content ?? ''
    payloadValid &&= parsed.model === 'qa-r3-debate' && parsed.stream === false &&
      typeof sourceId === 'string' && prompt.includes('[' + sourceId + ']') && prompt.includes(sourceUrl) &&
      !req.headers.authorization && !req.headers['x-api-key']
    if (!payloadValid) { res.writeHead(400).end(); return }
    const roles = ['insider', 'public', 'skeptic', 'historian', 'viral_analyst']
    const messages = roles.map((observerRole, index) => ({
      observerRole, observerName: '测试观察员 ' + (index + 1), stanceTag: '待核实',
      content: invalidCitation ? rejected : index === 0 ? evidence : '本地夹具补充判断 ' + (index + 1),
      citedSourceIds: [invalidCitation ? 'src_outside_fixture' : sourceId], round: 1,
    }))
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ message: { content: JSON.stringify({
      messages, consensus: ['以可重复测量为准'], coreDivergences: ['现有样本数量不足'],
      branches72h: [
        { title: '公开复算结果', probabilityRange: '40–60%', triggerSignal: '出现多轮数据', outcomeSummary: '再判断差异' },
        { title: '未见新结果', probabilityRange: '40–60%', triggerSignal: '暂无新增样本', outcomeSummary: '保持不确定' },
      ],
    }) } }))
  } catch { payloadValid = false; res.writeHead(400).end() }
})

function passed(label, value) {
  report.checks.push({ label, ...value })
  console.log('PASS ·', label)
}

async function launch() {
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    XDG_CONFIG_HOME: join(profile, 'config'), XDG_CACHE_HOME: join(profile, 'cache'),
    XDG_DATA_HOME: join(profile, 'data'), XDG_STATE_HOME: join(profile, 'state') }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.GLASSNEWS_UPDATE_FEED_URL
  app = await electron.launch({
    executablePath, env, chromiumSandbox: true, timeout: 45_000 * scale,
    args: ['--user-data-dir=' + profile, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
  })
  app.process().stderr.on('data', part => {
    for (const line of String(part).split('\n')) {
      if (/Error occurred in handler for |A JavaScript error occurred in the main process|Uncaught Exception|UnhandledPromiseRejection/i.test(line))
        report.errors.push(line.replaceAll(profile, '<test-profile>').slice(0, 240))
    }
  })
  expect(await app.evaluate(({ app }) => [process.platform, app.isPackaged, app.commandLine.hasSwitch('no-sandbox')]))
    .toEqual(['linux', true, false])
  page = await app.firstWindow({ timeout: 30_000 * scale })
  page.setDefaultTimeout(15_000 * scale)
  page.on('pageerror', e => report.errors.push(e.message.replaceAll(profile, '<test-profile>')))
  await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible()
}

async function enterDebate() {
  const nav = page.getByRole('navigation', { name: '核心视图' })
  // On reload/restart, load the now-tracked topic by ID before opening the AI desk.
  await nav.getByRole('button', { name: /关注与收藏/ }).click()
  await nav.getByRole('button', { name: /AI 研判台/ }).click()
  await page.getByRole('tab', { name: '多方研判', exact: true }).click()
  const select = page.getByRole('combobox', { name: '当前研判议题' })
  await select.selectOption(topicId, { timeout: 25_000 * scale })
  await expect(select).toHaveValue(topicId)
}

const runs = () => page.evaluate(id => window.glassNewsDesktop.backendDebateRuns(id), topicId)

try {
  await new Promise((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', done)
  })
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  await launch()
  await expect.poll(() => page.evaluate(() => window.glassNewsDesktop.getSettings())).toBeTruthy()
  expect(await page.evaluate(() => window.glassNewsDesktop.listCredentials())).toEqual({})
  const view = page.getByRole('navigation', { name: '核心视图' })
  await expect(view.getByRole('button', { name: /实时热点/ })).toBeVisible()
  await page.getByRole('button', { name: '顶栏更多' }).click()
  await page.getByRole('menuitem', { name: '导入素材' }).click()
  const capture = page.getByRole('dialog', { name: '导入素材' })
  await capture.getByLabel('输入或粘贴链接与讨论摘录').fill(sourceUrl + '\n测试样例：公开材料要求重复测量。')
  await capture.getByRole('radio', { name: '新建本地热点' }).click()
  await capture.getByRole('textbox', { name: '新议题标题' }).fill(topicText)
  await capture.getByRole('button', { name: '仅保存到本地并更新变化' }).click()
  await expect(capture).toBeHidden()
  const cluster = await page.evaluate(async (title) =>
    (await window.glassNewsDesktop.backendListClusters({ limit: 1000 })).find(row => row.headline === title), topicText)
  expect(cluster?.id).toBeTruthy()
  topicId = cluster.id
  sourceId = cluster.sources.find(item => item.url === sourceUrl)?.id
  expect(sourceId).toMatch(/^src_/)

  // Start with the unchanged Windows-style cloud slot but no stored key.
  await enterDebate()
  await expect(page.getByText('该议题暂无研判内容')).toBeVisible()
  expect(report.calls).toBe(0)
  await page.getByRole('button', { name: '开始真实研判' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '未找到已加密保存的模型密钥' })).toBeVisible()
  expect(report.calls).toBe(0)
  await expect.poll(runs).toMatchObject([{ status: 'failed', errorCode: 'credential_missing' }])
  passed('免 Key 主链和显式无密钥研判：没有模型调用，也没有假研判')

  // Configure exactly one loopback model; provider transport and response parser stay real.
  expect(await page.evaluate(async base => {
    const current = await window.glassNewsDesktop.getSettings()
    const byok = current.byok
    return window.glassNewsDesktop.saveSettings({ ...current, byok: {
      ...byok,
      providers: byok.providers.map(provider => provider.id === 'ollama-local'
        ? { ...provider, baseUrl: base, enabled: true, models: ['qa-r3-debate'] }
        : provider),
      slots: { ...byok.slots, fastDebateModel: { providerId: 'ollama-local', model: 'qa-r3-debate' } },
    } })
  }, baseUrl)).toBe(true)
  await page.reload()
  await enterDebate()
  await page.getByRole('button', { name: '开始真实研判' }).click()
  const discussion = page.getByRole('region', { name: '多方研判讨论区' })
  await expect(discussion.getByText(evidence, { exact: true })).toBeVisible()
  await expect(discussion.getByText('5 个视角', { exact: false })).toBeVisible()
  const citation = discussion.getByRole('button', { name: /^\[S1 · / }).first()
  await expect(citation).toHaveAttribute('data-source-id', sourceId)
  await citation.click()
  const anchor = page.locator('article[data-source-id="' + sourceId + '"]')
  await expect(anchor).toBeVisible()
  await expect(anchor.getByRole('button', { name: '原文' })).toBeVisible()
  expect(report.calls).toBe(1)
  expect(payloadValid).toBe(true)
  const completed = (await runs()).find(run => run.status === 'completed')
  expect(completed.output.messages[0].citedSourceIds).toEqual([sourceId])
  passed('本地模型请求、五视角、真实信源编号及跳转、SQLite 成功记录')

  invalidCitation = true
  await discussion.getByRole('button', { name: '重新运行研判' }).click()
  await expect(discussion.getByRole('alert').filter({ hasText: '模型引用了当前议题之外的信源' })).toBeVisible()
  await expect(discussion.getByText(rejected, { exact: true })).toHaveCount(0)
  await expect(discussion.getByText(evidence, { exact: true })).toBeVisible()
  await expect.poll(runs).toMatchObject([
    { status: 'failed', errorCode: 'invalid_citation' }, { status: 'completed', id: completed.id }, { status: 'failed', errorCode: 'credential_missing' },
  ])
  expect(report.calls).toBe(2)
  passed('越界引用被拒绝，有可见错误和历史，不覆盖上一次有效结果')

  await app.close()
  await launch()
  await enterDebate()
  await expect(page.getByRole('region', { name: '多方研判讨论区' }).getByText(evidence, { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '研判运行历史' }).getByText('已完成', { exact: true })).toBeVisible()
  expect(report.calls).toBe(2)
  await app.close()
  app = undefined
  const database = new DatabaseSync(join(profile, 'glassnews.db'), { readOnly: true })
  try {
    expect(database.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
    expect(database.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  } finally { database.close() }
  expect(report.errors).toEqual([])
  passed('同一应用重启恢复研判与历史、不重新调用模型、SQLite 完整')
} catch (error) {
  report.failure = String(error.stack ?? error)
  console.error(report.failure)
  process.exitCode = 1
} finally {
  await app?.close().catch(() => {})
  await new Promise(done => server.close(done))
  mkdirSync(resolve(output, '..'), { recursive: true })
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
