import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { verificationArtifacts } from './qa/verification-artifacts.mjs'
import { _electron as electron, expect } from '@playwright/test'

const temp = realpathSync(tmpdir())
const userDataDir = mkdtempSync(join(temp, 'gn-r10-userdata-'))
const out = resolve(verificationArtifacts())
mkdirSync(out, { recursive: true })
const packagedLinux = process.platform === 'linux' && process.argv.includes('--packaged-linux')
const linuxExe = process.env.GLASSNEWS_TEST_EXE
const scale = packagedLinux && process.argv.includes('--slow-host') ? 3 : 1
const report = { packagedLinux, guidance: 'AI replies are synthetic local-loopback fixtures', checks: [], optics: [],
  consoleErrors: [], pageErrors: [], mockCalls: 0 }
let app
let page
let mode = 'normal'

function passed(name, details) {
  report.checks.push({ name, details, ok: true })
  console.log('PASS · ' + name)
}

function seedPayload() {
  return JSON.stringify({
    cohorts: [
      { name: '工程内核派', regionFocus: 'cn', sharePercent: 30, avgSentiment: -0.15, dominantNarrative: '先看并发尾延迟' },
      { name: '应用开发者', regionFocus: 'cn', sharePercent: 26, avgSentiment: 0.35, dominantNarrative: '关心接入成本' },
      { name: '海外评测社区', regionFocus: 'en', sharePercent: 24, avgSentiment: -0.05, dominantNarrative: '对照基线复算' },
      { name: '泛讨论人群', regionFocus: 'global', sharePercent: 20, avgSentiment: 0.1, dominantNarrative: '等直观对比' },
    ],
    polarization: 46,
    anchorSummary: '起点观望偏谨慎，技术派要求独立复算',
    variables: [
      { label: '团队开源并发压测脚本', impactSummary: '技术疑虑下降' },
      { label: '独立云厂商测出尾延迟翻倍', impactSummary: '质疑占上风' },
      { label: '主流云厂商跟进同规格实例', impactSummary: '应用开发者声量放大' },
    ],
    posts: [{ personaName: '阿澄 · 推理内核工程师', cohortName: '工程内核派', content: '先看 batch=1 的精度边界，别急着下结论。' }],
  })
}

function stepPayload(hour) {
  const drift = hour / 200
  return JSON.stringify({
    cohorts: [
      { id: 'c1', sharePercent: 29, avgSentiment: -0.1 + drift, dominantNarrative: '复核并发数据' },
      { id: 'c2', sharePercent: 27, avgSentiment: 0.4 + drift, dominantNarrative: '关注接入成本' },
      { id: 'c3', sharePercent: 24, avgSentiment: -0.02 + drift, dominantNarrative: '对照基线复算' },
      { id: 'c4', sharePercent: 20, avgSentiment: 0.12 + drift, dominantNarrative: '等对比结论' },
    ],
    polarization: 40 + Math.round(hour / 4),
    maxDivergence: `+${hour}h 是否采信第三方复算`,
    summary: `+${hour}h 群体由观望转向要求实证`,
    posts: [{ personaName: '阿澄 · 推理内核工程师', cohortId: 'c1', content: `+${hour}h 我仍先看独立实测。` }],
  })
}

function briefPayload() {
  return JSON.stringify({
    executiveSummary: '主导群体仍是工程内核派，最大风险是成本说法无法复现；建议盯住第三方复算与尾延迟实测。',
    predictions: [
      { claim: '48 小时内出现第三方独立复算', checkCriteria: '出现 ≥1 篇带数据的独立复算', confidence: '中' },
    ],
  })
}

const server = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    let payload = {}
    try {
      payload = JSON.parse(body || '{}')
    } catch {
      payload = {}
    }
    const prompt = payload.messages?.[0]?.content ?? ''
    const content = prompt.includes('模拟群体访谈')
      ? JSON.stringify({ answer: '我们此刻最担心尾延迟无法复现，会先等第三方复算结果。', citedSourceIds: [] })
      : prompt.includes('Stage 3')
        ? briefPayload()
        : prompt.includes('Stage 2')
          ? stepPayload(Number(prompt.match(/\+(\d+)h）的群体状态/)?.[1] ?? 12))
          : seedPayload()
    const heavy = mode === 'heavy'
    const delay = mode === 'slow' ? 900 : mode === 'stream' ? 280 : 40
    setTimeout(() => {
      report.mockCalls += 1
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          message: { content },
          prompt_eval_count: heavy ? 2600 : 120,
          eval_count: heavy ? 400 : 80,
        }),
      )
    }, delay)
  })
})

await new Promise((done) => server.listen(0, '127.0.0.1', done))
const mockUrl = `http://127.0.0.1:${server.address().port}`
const mockBaseUrl = `${mockUrl}/v1`

async function frames(count = 20) {
  await page.evaluate(async (total) => {
    for (let step = 0; step < total; step++) await new Promise(requestAnimationFrame)
  }, count)
}

/** 列表接口只回摘要，按需拉取详情补全 doc 供验收断言使用。 */
async function listSwarmRunsWithDoc(topicId) {
  return page.evaluate(async (id) => {
    const runs = await window.glassNewsDesktop.swarmRuns(id)
    return Promise.all(
      runs.map(async (run) => {
        const detail = await window.glassNewsDesktop.swarmRunDetail(run.id)
        return { ...run, doc: detail?.doc }
      }),
    )
  }, topicId)
}

async function measureOptics(width, height) {
  await page.mouse.move(width * 0.42, height * 0.55)
  await frames()
  const ready = await page.evaluate(() => document.querySelectorAll('[data-glass-host][data-glass-ready]').length)
  if (packagedLinux && !ready) {
    const layout = await page.evaluate(() => ({
      hosts: document.querySelectorAll('[data-glass-host]').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }))
    expect(layout.hosts).toBeLessThanOrEqual(8)
    expect(layout.overflow).toBe(false)
    return { ...layout, idle: null, move: null, webglMeasured: false }
  }
  await page.evaluate(() => {
    const proto = WebGL2RenderingContext.prototype
    const methods = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']
    const restore = methods.map((key) => {
      const original = proto[key]
      proto[key] = function (...args) {
        window.r10FrameProbe.draws += 1
        return original.apply(this, args)
      }
      return () => {
        proto[key] = original
      }
    })
    window.r10FrameProbe = { draws: 0, restore: () => restore.forEach((undo) => undo()) }
  })
  try {
    const settled = await page.evaluate(async () => {
      const deadline = performance.now() + 4000
      let last = window.r10FrameProbe.draws
      let quiet = 0
      while (quiet < 24 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        const current = window.r10FrameProbe.draws
        quiet = last === current ? quiet + 1 : 0
        last = current
      }
      window.r10FrameProbe.draws = 0
      return quiet === 24
    })
    expect(settled, 'WebGL 应在推演视图加载后进入待机').toBe(true)
    await frames()
    const idle = await page.evaluate(() => window.r10FrameProbe.draws)
    for (let step = 0; step < 12; step++) {
      await page.mouse.move(width * 0.42 + step * 4, height * 0.55)
    }
    await frames()
    const optics = await page.evaluate(
      (idleValue) => ({
        idle: idleValue,
        move: window.r10FrameProbe.draws - idleValue,
        hosts: document.querySelectorAll('[data-glass-host]').length,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      }),
      idle,
    )
    expect(optics.hosts).toBeLessThanOrEqual(8)
    expect(optics.overflow).toBe(false)
    expect(optics.idle).toBe(0)
    expect(optics.move).toBe(0)
    return { ...optics, webglMeasured: ready > 0 }
  } finally {
    await page.evaluate(() => window.r10FrameProbe.restore())
  }
}

async function openSwarmTab() {
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await nav.getByRole('button', { name: /AI 研判台/ }).click()
  await page.getByRole('tab', { name: '趋势推演' }).click()
  await expect(
    page.getByRole('button', { name: /基准推演|条件分叉/ }).first(),
  ).toBeVisible({ timeout: 15_000 * scale })
}

/** 固定到验收自己采集的议题，避免被真实热榜的默认选中项带偏。 */
async function selectSwarmTopic(clusterId) {
  const select = page.getByLabel('当前研判议题')
  await select.selectOption(clusterId)
  await expect(select).toHaveValue(clusterId)
  await frames(6)
}

/** 重载会话后，先进入关注页触发已跟踪议题的定向补载，再进入推演页。 */
async function restoreTrackedTopic() {
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await nav.getByRole('button', { name: /关注与收藏/ }).click()
  await frames(10)
  await openSwarmTab()
}

async function saveSettingsPatch(patch) {
  const ok = await page.evaluate(async (payload) => {
    const current = await window.glassNewsDesktop.getSettings()
    const next = { ...current, byok: { ...current.byok, ...payload } }
    return window.glassNewsDesktop.saveSettings(next)
  }, patch)
  expect(ok).toBe(true)
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav.getByRole('button', { name: /实时热点/ })).toBeVisible({ timeout: 20_000 * scale })
}

try {
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', ELECTRON_ENABLE_LOGGING: '0' }
  if (packagedLinux) {
    expect(linuxExe, 'Set GLASSNEWS_TEST_EXE to the build under test').toBeTruthy()
    env.GLASSNEWS_DISABLE_UPDATE_CHANNEL = '1'
    delete env.ELECTRON_RUN_AS_NODE
    delete env.GLASSNEWS_UPDATE_FEED_URL
  }
  app = await electron.launch({
    ...(packagedLinux ? { executablePath: resolve(linuxExe), chromiumSandbox: true } : {}),
    args: packagedLinux
      ? [`--user-data-dir=${userDataDir}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
      : ['.', `--user-data-dir=${userDataDir}`],
    env,
    timeout: 30_000 * scale,
  })
  if (packagedLinux) {
    expect(await app.evaluate(({ app }) => [app.isPackaged, app.commandLine.hasSwitch('no-sandbox')]))
      .toEqual([true, false])
  }
  page = await app.firstWindow()
  if (packagedLinux) page.setDefaultTimeout(10_000 * scale)
  page.on('console', (message) => {
    if (message.type() === 'error') report.consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => report.pageErrors.push(String(error)))
  await page.waitForLoadState('domcontentloaded')
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav.getByRole('button', { name: /实时热点/ })).toBeVisible({ timeout: 25_000 * scale })
  passed('隔离桌面启动')

  // 首次冷启动时 settings.json 尚未落盘，等渲染层完成持久化后再打补丁。
  await expect
    .poll(() => page.evaluate(async () => Boolean(await window.glassNewsDesktop.getSettings())), {
      timeout: 20_000 * scale,
    })
    .toBe(true)

  // 把本地推演模型指向回环 Mock 服务（真实走主进程 fetch）
  await saveSettingsPatch({
    providers: (
      await page.evaluate(async () => (await window.glassNewsDesktop.getSettings()).byok.providers)
    ).map((provider) =>
      provider.id === 'ollama-local'
        ? { ...provider, enabled: true, baseUrl: mockBaseUrl }
        : provider,
    ),
    slots: { swarmAgentModel: { providerId: 'ollama-local', model: 'qwen4' } },
    swarmTokenBudget: 30_000,
  })
  passed('推演模型槽位指向本地回环服务')

  // 通过真实 UI 快捕写入：新专题由 ensureBackendCluster 定向补入，
  // 不再依赖已经移除的 manual 全局置顶排序（纯 IPC 写入不会触发 UI 补载）。
  const captureInput =
    '开源推理框架并发压测引发争议 — 社区围绕并发尾延迟与单位成本说法出现分歧，国内开发者要求独立复算。'
  await page.getByRole('button', { name: '顶栏更多' }).click()
  await page.getByRole('toolbar', { name: '顶栏工具' })
    .getByRole('menuitem', { name: '导入素材', exact: true }).click()
  const captureDialog = page.getByRole('dialog', { name: '导入素材' })
  await captureDialog.getByLabel('输入或粘贴链接与讨论摘录').fill(captureInput)
  await captureDialog.getByRole('radio', { name: '新建本地热点' }).click()
  await captureDialog.getByLabel('新议题标题').fill('开源推理框架并发压测争议（R10 验收专题）')
  await captureDialog.getByRole('button', { name: '立即干净精读' }).click()
  await expect(captureDialog).toBeHidden({ timeout: 25_000 * scale })
  const capturedCluster = await page.evaluate(async () => {
    const rows = await window.glassNewsDesktop.backendListClusters({ offset: 0, limit: 1000 })
    return rows.find((row) => row.headline.includes('R10 验收专题')) ?? null
  })
  expect(capturedCluster?.id).toBeTruthy()
  const captured = { ok: true, cluster: capturedCluster }
  passed('真实入库议题已生成（快捕 UI → 定向补载）')

  await openSwarmTab()
  await selectSwarmTopic(captured.cluster.id)
  await expect(page.getByText('还没有这条议题的推演记录')).toBeVisible()
  passed('推演空态与开始入口')

  // 放慢 Mock 单次响应，验证「运行中」就已边算边画且落盘时间步/Token 递增
  mode = 'stream'
  await page.getByRole('button', { name: /开始基准推演/ }).first().click()
  const streaming = await page.evaluate(async ({ clusterId, scale }) => {
    const deadline = performance.now() + 8000 * scale
    const seen = { running: false, steps: 0, tokens: 0, liveUi: false }
    while (performance.now() < deadline) {
      const runs = await window.glassNewsDesktop.swarmRuns(clusterId)
      const running = runs.find((run) => run.status === 'running')
      if (!running) {
        if (seen.running) break
      } else {
        seen.running = true
        const detail = await window.glassNewsDesktop.swarmRunDetail(running.id)
        const steps = detail?.doc?.timeline?.length ?? 0
        if (steps >= 1) {
          const text = document.body.innerText
          if (
            text.includes('中止推演') &&
            text.includes('各群体讨论占比与态度') &&
            text.includes('模拟推演 · 非真实发言')
          ) {
            seen.liveUi = true
          }
        }
        seen.steps = Math.max(seen.steps, steps)
        seen.tokens = Math.max(seen.tokens, detail?.tokensUsed ?? 0)
      }
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
    return seen
  }, { clusterId: captured.cluster.id, scale })
  report.streaming = streaming
  expect(streaming.running, '应观测到运行中的推演记录').toBe(true)
  expect(streaming.steps, '运行中应已有真实时间步落盘').toBeGreaterThanOrEqual(1)
  expect(streaming.tokens, '运行中 Token 应递增').toBeGreaterThan(0)
  expect(streaming.liveUi, '主区应在推演进行中边算边画').toBe(true)
  mode = 'normal'
  await expect(page.getByText('舆论极化度')).toBeVisible({ timeout: 60_000 * scale })
  await expect
    .poll(
      () =>
        page.evaluate(async (clusterId) =>
          (await window.glassNewsDesktop.swarmRuns(clusterId)).some(
            (run) => run.status === 'completed',
          ),
          captured.cluster.id,
        ),
      { timeout: 90_000 * scale },
    )
    .toBe(true)
  await expect(page.getByText('各群体讨论占比与态度')).toBeVisible({ timeout: 30_000 * scale })
  await page.getByText('分支与结论', { exact: true }).click()
  await expect(page.getByText('推演总评')).toBeVisible({ timeout: 20_000 * scale })
  await expect(page.getByText(/主导群体仍是工程内核派/)).toBeVisible()
  await page.getByText('假设与发言', { exact: true }).click()
  await expect(page.getByText(/基准趋势/).first()).toBeVisible()
  passed('流式基准推演：运行中实时时间步/Token 与落盘总评', {
    streaming,
    mockCalls: report.mockCalls,
  })

  for (const size of [
    { width: 1440, height: 900 },
    { width: 1180, height: 760 },
  ]) {
    await app.evaluate(
      ({ BrowserWindow }, next) => BrowserWindow.getAllWindows()[0].setContentSize(next.width, next.height),
      size,
    )
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([
      size.width,
      size.height,
    ])
    report.optics.push({ view: '趋势推演', ...size, ...(await measureOptics(size.width, size.height)) })
  }
  const opticsLabel = packagedLinux && report.optics.some((entry) => !entry.webglMeasured)
    ? '双尺寸推演视图布局与宿主预算（回退界面不计为 WebGL2 检测）'
    : '双尺寸推演视图 WebGL2 零绘制与宿主预算'
  passed(opticsLabel, report.optics)

  // 真实快照回测：运行开始后写入一条同题快照（走真实采集路径），重载后应出现菱形点
  const backtestCapture = await page.evaluate(async (clusterId) => {
    const result = await window.glassNewsDesktop.backendCapture({
      rawInput: '独立复算：并发尾延迟数据未能复现，需重新核对测试条件。',
      clusterId,
    })
    const snapshots = await window.glassNewsDesktop.backendListSnapshots(clusterId)
    const runs = await window.glassNewsDesktop.swarmRuns(clusterId)
    return {
      ok: result.ok,
      topicId: result.cluster?.id,
      snapshots: snapshots.map((snapshot) => ({
        id: snapshot.id,
        createdAt: snapshot.createdAt,
        trigger: snapshot.trigger,
      })),
      latestRun: runs[0] ? { id: runs[0].id, startedAt: runs[0].startedAt, status: runs[0].status } : null,
    }
  }, captured.cluster.id)
  report.backtestCapture = backtestCapture
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await expect(nav.getByRole('button', { name: /实时热点/ })).toBeVisible({ timeout: 25_000 * scale })
  await restoreTrackedTopic()
  await selectSwarmTopic(captured.cluster.id)
  await expect(page.locator('[data-testid="dualfork-backtest"]').first()).toBeVisible({
    timeout: 20_000 * scale,
  })
  passed('推演 vs 真实走势回测叠画（零额外 Token）')

  // 条件分叉：勾选假设条件 → 滑动/键盘确认（控件支持 End 直达终点确认）
  const rail = page.getByRole('complementary', { name: '假设条件与推演结论' })
  await rail.getByRole('checkbox').first().check()
  await expect(page.getByText(/待分叉条件 1 项/)).toBeVisible({ timeout: 15_000 * scale })
  const slider = page.getByRole('slider', { name: /滑动确认/ })
  await expect(slider).toBeEnabled({ timeout: 15_000 * scale })
  await slider.focus()
  const box = await slider.boundingBox()
  expect(box).not.toBeNull()
  // 先做一次真实指针拖拽（≥90% 行程才算确认），再用键盘 End 兜底确认。
  await page.mouse.move(box.x + 12, box.y + box.height / 2)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(box.x + 12 + (box.width - 24) * (step / 10), box.y + box.height / 2)
    await page.waitForTimeout(16)
  }
  await page.mouse.up()
  report.forkDrag = await page.evaluate(() =>
    document.querySelector('[role="slider"]')?.getAttribute('aria-valuenow'),
  )
  await slider.focus()
  await page.keyboard.press('End')
  await page.waitForTimeout(500)
  report.forkError = await page
    .locator('[role="alert"]')
    .allTextContents()
    .catch(() => [])
  const forkRuns = await page.evaluate(
    async (clusterId) =>
      (await window.glassNewsDesktop.swarmRuns(clusterId)).map((run) => ({
        id: run.id,
        parentRunId: run.parentRunId,
        status: run.status,
        errorCode: run.errorCode,
        errorMessage: run.errorMessage,
      })),
    captured.cluster.id,
  )
  report.forkRuns = forkRuns
  const forked = forkRuns.find((run) => run.parentRunId)
  expect(forked, `条件分叉未产生记录：${JSON.stringify(forkRuns)}`).toBeTruthy()
  report.uiForkText = await page.evaluate(() =>
    document.body.innerText
      .split('\n')
      .filter((line) => line.includes('分叉') || line.includes('基准趋势'))
      .slice(0, 10),
  )
  await expect(page.getByText(/条件分叉 · 自 \+/)).toBeVisible({ timeout: 30_000 * scale })
  await expect(page.getByText('分叉偏离', { exact: true })).toBeVisible()
  passed('反事实条件分叉（+0h 生效）', { mockCalls: report.mockCalls })

  // 真实中止：慢响应下发起新推演并立即中止，已完成时间步必须留盘
  mode = 'slow'
  await page.getByRole('button', { name: /重新运行基准推演/ }).first().click()
  await expect(page.getByRole('button', { name: '中止推演' })).toBeVisible({ timeout: 20_000 * scale })
  // 等到 +0h 锚点已落盘再中止：验收「保留已完成时间步」而不是零产物。
  await expect
    .poll(
      () =>
        page.evaluate(async (clusterId) => {
          const runs = await window.glassNewsDesktop.swarmRuns(clusterId)
          const running = runs.find((run) => run.status === 'running')
          if (!running) return 0
          const detail = await window.glassNewsDesktop.swarmRunDetail(running.id)
          return detail?.doc?.timeline?.length ?? 0
        }, captured.cluster.id),
      { timeout: 30_000 * scale },
    )
    .toBeGreaterThanOrEqual(1)
  await page.getByRole('button', { name: '中止推演' }).click()
  await expect(page.getByRole('button', { name: '中止推演' })).toBeHidden({ timeout: 20_000 * scale })
  mode = 'normal'
  const aborted = (await listSwarmRunsWithDoc(captured.cluster.id)).filter(
    (run) => run.status === 'aborted',
  )
  expect(aborted.length).toBeGreaterThan(0)
  expect(aborted.some((run) => (run.doc?.timeline?.length ?? 0) >= 1)).toBe(true)
  passed('真实中止并保留已完成时间步', {
    aborted: aborted.map((run) => ({ status: run.status, steps: run.doc?.timeline?.length })),
  })

  // 预算硬闸门：4K 预算 + 高用量模型 → 只保留 +0h 后立即停手
  await saveSettingsPatch({ swarmTokenBudget: 4000 })
  await restoreTrackedTopic()
  mode = 'heavy'
  await selectSwarmTopic(captured.cluster.id)
  await page.getByRole('button', { name: /重新运行基准推演|开始基准推演/ }).first().click()
  await expect(page.getByText(/已达 4000 tokens 预算/)).toBeVisible({ timeout: 40_000 * scale })
  const truncated = (await listSwarmRunsWithDoc()).find(
    (run) => run.errorCode === 'budget_exhausted',
  )
  expect(truncated).toBeTruthy()
  expect(truncated.doc?.timeline?.length).toBe(1)
  passed('真实 Token 预算硬闸门截断并保留前段')
  mode = 'normal'
  await saveSettingsPatch({ swarmTokenBudget: 30_000 })

  // 多轮访谈：真实模型回答 + 按 (run, cohort) 落盘
  await restoreTrackedTopic()
  await selectSwarmTopic(captured.cluster.id)
  await page.getByRole('button', { name: '访谈' }).first().click()
  const drawer = page.getByRole('dialog', { name: /模拟群体访谈/ })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText('模拟推演 · 非真实发言', { exact: false })).toBeVisible()
  await drawer.getByRole('button', { name: '你们此刻最担心的是什么？' }).click()
  await expect(drawer.getByText(/尾延迟无法复现/)).toBeVisible({ timeout: 40_000 * scale })
  await drawer.getByRole('button', { name: '关闭访谈' }).click()
  await page.getByRole('button', { name: '访谈' }).first().click()
  await expect(
    page.getByRole('dialog', { name: /模拟群体访谈/ }).getByText(/尾延迟无法复现/),
  ).toBeVisible({ timeout: 20_000 * scale })
  await page.getByRole('dialog', { name: /模拟群体访谈/ }).getByRole('button', { name: '关闭访谈' }).click()
  passed('模拟群体访谈多轮持久化')

  // Markdown 导出：附带趋势推演摘要
  await page.getByRole('button', { name: '顶栏更多' }).click()
  await page.getByRole('menuitem', { name: '导出报告' }).click()
  const exportDialog = page.getByRole('dialog', { name: '导出分析报告' })
  await expect(exportDialog).toBeVisible({ timeout: 20_000 * scale })
  await exportDialog.getByText('Markdown 文稿 (.md)').click()
  const includeSwarm = exportDialog.getByLabel('附带趋势推演摘要')
  await expect(includeSwarm).toBeChecked()
  await expect(exportDialog.getByText('## 趋势推演摘要', { exact: false })).toBeVisible({
    timeout: 20_000 * scale,
  })
  passed('Markdown 导出附带推演摘要')
  await exportDialog.getByRole('button', { name: '关闭导出预览' }).click()

  // 槽位清晰提示：默认仍指向本地 Ollama，但已配置云端凭据时顶部提示并支持一键改用
  const savedCredential = await page.evaluate(() =>
    window.glassNewsDesktop.saveCredential('deepseek', 'sk-verify-r10-000000000000'),
  )
  expect(savedCredential.ok, savedCredential.error || 'The test credential must be saved in the OS keyring').toBe(true)
  expect(await page.evaluate(async () => (await window.glassNewsDesktop.listCredentials()).deepseek?.configured)).toBe(true)
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await expect(nav.getByRole('button', { name: /实时热点/ })).toBeVisible({ timeout: 25_000 * scale })
  await restoreTrackedTopic()
  await selectSwarmTopic(captured.cluster.id)
  await expect(page.getByText(/默认推演模型指向本地 Ollama/)).toBeVisible({ timeout: 20_000 * scale })
  const applySlot = page.getByRole('button', { name: /改用已就绪模型/ })
  await expect(applySlot).toBeVisible()
  await applySlot.click()
  await expect(page.getByText(/默认推演模型指向本地 Ollama/)).toBeHidden({ timeout: 10_000 * scale })
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await window.glassNewsDesktop.getSettings()).byok.slots.swarmAgentModel,
      ),
    )
    .toMatchObject({ providerId: 'deepseek' })
  const switchedSlot = await page.evaluate(
    async () => (await window.glassNewsDesktop.getSettings()).byok.slots.swarmAgentModel,
  )
  report.slotSwitch = switchedSlot
  passed('默认本地 Ollama + 云端凭据时顶部提示可一键改用', switchedSlot)
  await saveSettingsPatch({ slots: { swarmAgentModel: { providerId: 'ollama-local', model: 'qwen4' } } })
  await page.evaluate(() => window.glassNewsDesktop.deleteCredential('deepseek'))

  expect(report.consoleErrors).toEqual([])
  expect(report.pageErrors).toEqual([])
  passed('控制台与页面零错误')
} catch (error) {
  report.checks.push({ ok: false, name: 'R10 实窗验收', details: String(error?.stack ?? error) })
  console.error(error)
  process.exitCode = 1
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(out, 'r10-verify-failure.png') }).catch(() => {})
  }
} finally {
  await app?.close().catch(() => {})
  await new Promise((done) => server.close(() => done()))
  writeFileSync(
    join(out, 'r10-verify-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  const target = realpathSync(userDataDir)
  if (dirname(target) === temp && basename(target).startsWith('gn-r10-userdata-')) {
    rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
