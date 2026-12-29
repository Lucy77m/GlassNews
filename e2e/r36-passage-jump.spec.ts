import { expect, test, type Page } from '@playwright/test'
import { resizeR29, withR29Window } from './helpers/r29-electron-fixture'
import { askLibrary, importText, searchLibrary, setLibraryAppearance, type TestBridge } from './helpers/r36-library'

async function activeMatchVisibleInReader(page: Page) {
  return page.evaluate(() => {
    const active = document.querySelector<HTMLElement>('[data-find-active="true"]')
    const scroller = active?.closest<HTMLElement>('[data-reader-body]')
    if (!active || !scroller) return null
    const markRect = active.getBoundingClientRect()
    const boxRect = scroller.getBoundingClientRect()
    return {
      text: active.textContent ?? '',
      scrollTop: scroller.scrollTop,
      inView: markRect.top >= boxRect.top - 4 && markRect.bottom <= boxRect.bottom + 4,
    }
  })
}

async function waitForActiveMatchInView(page: Page, expectedText: string) {
  await expect.poll(async () => {
    const state = await activeMatchVisibleInReader(page)
    return state ? { text: state.text, inView: state.inView, scrolled: state.scrollTop > 0 } : null
  }, { timeout: 10_000 }).toEqual({ text: expectedText, inView: true, scrolled: true })
}

test('R36 W4 three entries land on the matched body passage, skip non-body hits, support repeat opens, keyboard and themes', async ({}, info) => {
  await withR29Window({ topics: 3 }, async (app, page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    const filler = Array.from({ length: 120 }, (_, idx) => `第 ${idx + 1} 节背景说明：系统架构与常规评测记录。`).join('\n\n')
    const longBody = [
      '开篇先提到 notNVIDIA 与 NVIDIA2，用来验证词边界不会被误跳。',
      filler,
      '最后一节明确指出 NVIDIA 推出了新一代互连方案。',
      '补充记录：CUDA 工具链也已同步升级，便于本地验证。',
    ].join('\n\n')

    await importText(page, '架构说明.txt', longBody)
    await importText(page, '英伟达年度摘要.txt', '本文件仅记录会议时间与地点。')
    await importText(page, '英伟达行业追踪.txt', '这是用于触发相关历史记忆的当前文档。')
    await setLibraryAppearance(page, { paperTheme: 'studio-white' })

    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    const findBar = page.locator('[data-article-find-bar]')
    const findInput = findBar.locator('input')

    // Entry 1: Ctrl+K -> My Library (alias body hit jumps to NVIDIA, skipping notNVIDIA)
    const search1 = await searchLibrary(page, '英伟达 互连方案')
    await search1.locator('[data-library-result="local_doc"]').first().click()
    await expect(reader).toBeVisible()
    await expect(findBar).toBeVisible()
    await expect(findInput).toHaveValue('互连方案')
    await expect(findBar.getByRole('status')).toHaveText('1 / 1')
    await waitForActiveMatchInView(page, '互连方案')

    // Escape closes find bar and returns focus to reading root
    await page.keyboard.press('Escape')
    await expect(findBar).toHaveCount(0)
    await expect(reader).toBeFocused()

    // Repeat open same doc with alias-only query -> jumps to NVIDIA (1 / 1, skips notNVIDIA)
    const searchAlias = await searchLibrary(page, '英伟达')
    await searchAlias.locator('[data-library-result="local_doc"]').filter({ hasText: '架构说明' }).click()
    await expect(findBar).toBeVisible()
    await expect(findInput).toHaveValue('NVIDIA')
    await expect(findBar.getByRole('status')).toHaveText('1 / 1')
    await waitForActiveMatchInView(page, 'NVIDIA')
    await page.screenshot({ path: info.outputPath('passage-light.png'), animations: 'disabled' })

    // Repeat open same doc with a different body term -> switches query and scrolls to CUDA
    const searchRepeat = await searchLibrary(page, 'CUDA 工具链')
    await searchRepeat.locator('[data-library-result="local_doc"]').first().click()
    await expect(findBar).toBeVisible()
    await expect(findInput).toHaveValue('CUDA')
    await waitForActiveMatchInView(page, 'CUDA')

    // Non-body (title-only) hit opens document without opening find bar
    const searchTitleOnly = await searchLibrary(page, '英伟达 会议时间')
    await searchTitleOnly.locator('[data-library-result="local_doc"]').first().click()
    await expect(reader).toContainText('本文件仅记录会议时间与地点。')
    // Title-only match for '英伟达' + body match '会议时间' opens '会议时间'; verify pure title-only query does not open find bar
    const searchPureTitle = await searchLibrary(page, '英伟达年度摘要')
    await searchPureTitle.locator('[data-library-result="local_doc"]').first().click()
    await expect(reader).toContainText('本文件仅记录会议时间与地点。')
    await expect(findBar).toHaveCount(0)

    // Entry 2: Copilot -> My Library -> Local evidence
    const evidence = await askLibrary(page, '英伟达有哪些资料？')
    await evidence.locator('[data-library-kind="local_doc"]').filter({ hasText: '架构说明' }).click()
    await expect(findBar).toBeVisible()
    await expect(findInput).toHaveValue('NVIDIA')
    await waitForActiveMatchInView(page, 'NVIDIA')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.press('Escape')
    await expect(findBar).toHaveCount(0)
    await expect(reader).toBeFocused()

    // Entry 3: Context Recall -> click recalled local doc
    const openTrigger = await searchLibrary(page, '用于触发相关历史记忆')
    await openTrigger.locator('[data-library-result="local_doc"]').first().click()
    await expect(reader).toContainText('这是用于触发相关历史记忆的当前文档。')
    const strip = page.getByTestId('context-recall-strip')
    await expect(strip).toBeVisible()
    await page.getByTestId('context-recall-toggle').click()
    await strip.getByRole('button', { name: /架构说明/ }).click()
    await expect(findBar).toBeVisible()
    await expect(findInput).toHaveValue('NVIDIA')
    await waitForActiveMatchInView(page, 'NVIDIA')

    // Dark paper (charcoal-ink) + dual viewports (1440x900 and 1180x760)
    await setLibraryAppearance(page, { paperTheme: 'charcoal-ink' })
    for (const [width, height] of [[1440, 900], [1180, 760]] as const) {
      await resizeR29(app, page, width, height)
      const searchDark = await searchLibrary(page, '英伟达')
      await searchDark.locator('[data-library-result="local_doc"]').filter({ hasText: '架构说明' }).click()
      await expect(findBar).toBeVisible()
      await expect(findInput).toHaveValue('NVIDIA')
      await waitForActiveMatchInView(page, 'NVIDIA')
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        glassHosts: Array.from(document.querySelectorAll<HTMLElement>('[data-glass-host]'))
          .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0).length,
      }))
      expect(layout.overflow).toBe(false)
      expect(layout.glassHosts).toBeLessThanOrEqual(8)
    }
    await page.screenshot({ path: info.outputPath('passage-dark.png'), animations: 'disabled' })
    expect(errors).toEqual([])
  })
})

test('R36 W4 opens documents older than the first 200 entries and separates missing from load errors', async () => {
  await withR29Window({ topics: 3 }, async (app, page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    const oldest = await importText(
      page,
      '最旧归档.txt',
      '早期归档导语\n\n' + '占位段落记录。\n\n'.repeat(60) + 'NVIDIA 第一代样本位于最旧归档末尾。',
    )
    const disposable = await importText(page, '待删资料.txt', '即将删除的临时资料。')

    await page.evaluate(async () => {
      const api = (window as unknown as { glassNewsDesktop: TestBridge }).glassNewsDesktop
      for (let i = 1; i <= 202; i += 1) {
        const res = await api.r23.localDocs.import({
          fileName: `batch-${String(i).padStart(3, '0')}.txt`,
          content: `批次记录 ${i}`,
        })
        if (!res.ok) throw new Error('import failed at ' + i)
      }
    })

    const listCheck = await page.evaluate(async (oldestId) => {
      const api = (window as unknown as { glassNewsDesktop: TestBridge }).glassNewsDesktop
      const list = await api.r23.localDocs.list()
      return { count: list.length, containsOldest: list.some((doc) => doc.id === oldestId) }
    }, oldest.id)
    expect(listCheck).toEqual({ count: 200, containsOldest: false })

    await setLibraryAppearance(page)

    // Open document #204 (beyond first 200) via Ctrl+K and land on matched passage
    const searchOld = await searchLibrary(page, '英伟达 第一代样本')
    await searchOld.locator('[data-library-result="local_doc"]').first().click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    const findBar = page.locator('[data-article-find-bar]')
    await expect(reader).toContainText('NVIDIA 第一代样本位于最旧归档末尾。')
    await expect(findBar).toBeVisible()
    await expect(findBar.locator('input')).toHaveValue('第一代样本')
    await waitForActiveMatchInView(page, '第一代样本')

    // Missing / deleted doc shows explicit missing state and returns cleanly to list
    await page.evaluate(async (id) => {
      const api = (window as unknown as { glassNewsDesktop: TestBridge }).glassNewsDesktop
      await api.r23.localDocs.remove(id)
      window.dispatchEvent(new CustomEvent('gn-open-local-doc', { detail: { docId: id, requestId: 9001 } }))
    }, disposable.id)
    const missingState = page.locator('[data-local-doc-state="missing"]')
    await expect(missingState).toBeVisible()
    await expect(missingState).toContainText('找不到这篇本地文档')
    await missingState.getByRole('button', { name: '返回本地文档' }).click()
    await expect(page.locator('[data-r34-local-docs-pane]')).toBeVisible()

    // Load failure state is distinct from missing/empty (real IPC rejection in isolated window)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('r23:local-docs-get')
      ipcMain.handle('r23:local-docs-get', () => {
        throw new Error('simulated local doc read failure')
      })
    })
    await page.evaluate((id) => {
      window.dispatchEvent(new CustomEvent('gn-open-local-doc', { detail: { docId: id, requestId: 9002 } }))
    }, oldest.id)
    const errorState = page.locator('[data-local-doc-state="error"]')
    await expect(errorState).toBeVisible()
    await expect(errorState).toContainText('本地文档加载失败')
    await expect(errorState.getByRole('button', { name: '重试' })).toBeVisible()
    await errorState.getByRole('button', { name: '返回本地文档' }).click()
    await expect(page.locator('[data-r34-local-docs-pane]')).toBeVisible()
    expect(errors).toEqual([])
  })
})
