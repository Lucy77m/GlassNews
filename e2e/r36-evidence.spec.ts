import { expect, test, type Page } from '@playwright/test'
import type { CreateHighlightInput } from '../src/contracts/r8'
import type { WorkspaceV1 } from '../src/contracts/workspace'
import { FIXTURE_TITLES, withR29Window } from './helpers/r29-electron-fixture'
import { askLibrary, importText, searchLibrary, setLibraryAppearance } from './helpers/r36-library'

type FixtureBridge = {
  getWorkspace(): Promise<WorkspaceV1 | null>
  saveWorkspace(workspace: WorkspaceV1): Promise<boolean>
  highlightsCreate(input: CreateHighlightInput): Promise<unknown>
  dossier: { create(input: { title: string }): Promise<{ id: string }> }
}

async function seedLibrary(page: Page) {
  const doc = await importText(page, '行业访谈.txt', '采访摘录\n\nNVIDIA 在会上介绍了计算平台。')
  await page.evaluate(async ({ titles, docId }) => {
    const api = (window as unknown as { glassNewsDesktop: FixtureBridge }).glassNewsDesktop
    const createdAt = new Date().toISOString()
    const current = await api.getWorkspace()
    await api.saveWorkspace({
      version: 1, trackings: {}, snapshots: [], changes: [], capsules: [], customClusters: [],
      appendedSourcesByCluster: {}, clusterOverrides: {}, demoRefreshStepByCluster: {},
      ...current, updatedAt: createdAt,
      // Both URLs are real entries in the local fixture's article cache.
      savedArticles: titles.slice(0, 2).map((title, index) => ({
        id: 'saved-' + index, title, url: 'https://glassnews-r29-qa.test/r29-qa-src-' + index,
        excerpt: '本地缓存内容', platform: 'cls', savedAt: createdAt, publishedAt: createdAt,
        note: index === 1 ? 'NVIDIA 的收藏笔记' : '无关的另一篇',
      })),
    })
    await api.highlightsCreate({
      articleUrl: 'local-doc://' + docId, articleTitle: '行业访谈', platform: 'local',
      quoteText: 'NVIDIA 在会上介绍了计算平台。', blockIndex: 1, startOffset: 0, endOffset: 18,
      note: '会议上的原话',
    })
    await api.highlightsCreate({
      articleUrl: 'https://glassnews-r29-qa.test/r29-qa-src-0', articleTitle: titles[0],
      quoteText: '其他资料里的高亮', blockIndex: 0, startOffset: 0, endOffset: 8,
    })
    await api.dossier.create({ title: 'NVIDIA 选题跟踪' })
    await api.dossier.create({ title: '另一份新建选题' })
  }, { titles: FIXTURE_TITLES, docId: doc.id })
  await setLibraryAppearance(page)
}

async function readReceipts(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { glassNewsDesktop: FixtureBridge }).glassNewsDesktop
    return (await api.getWorkspace())?.savedArticles?.map((article) => Boolean(article.readAt))
  })
}

test('R36 in-app citations go to the right highlight, dossier and saved article', async ({}, info) => {
  await withR29Window({ topics: 3 }, async (_app, page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await seedLibrary(page)
    const evidence = await askLibrary(page, '英伟达有哪些资料？')
    await expect(evidence.getByRole('button')).toHaveCount(4)
    await expect(evidence.locator('[data-library-alias]')).toHaveCount(4)
    await expect(evidence.locator('[data-library-kind="local_doc"]')).toContainText('发布时间未知')
    await expect(evidence).not.toContainText(FIXTURE_TITLES[0])
    await page.screenshot({ path: info.outputPath('evidence.png'), animations: 'disabled' })
    await evidence.locator('[data-library-kind="highlight"]').click()
    await expect(page.getByRole('blockquote')).toHaveText('NVIDIA 在会上介绍了计算平台。')
    await expect(evidence).toBeHidden()

    const search = await searchLibrary(page, '英伟达')
    await search.locator('[data-library-result="dossier"]').click()
    await expect(page.getByTestId('dossier-workspace')).toContainText('NVIDIA 选题跟踪')
    await expect(page.getByTestId('dossier-workspace')).not.toContainText('另一份新建选题')

    await askLibrary(page, '英伟达')
    await evidence.locator('[data-library-kind="local_doc"]').click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(reader).toContainText('NVIDIA 在会上介绍了计算平台。')
    expect(await readReceipts(page)).toEqual([false, false])

    await askLibrary(page, '英伟达')
    await evidence.locator('[data-library-kind="saved"]').click()
    await expect(reader).toContainText(FIXTURE_TITLES[1])
    await expect.poll(() => readReceipts(page)).toEqual([false, true])
    expect(errors).toEqual([])
  })
})

test('R36 context recall finds late cross-language passages, excludes self and leaves zero footprint on zero hits', async ({}, info) => {
  await withR29Window({ topics: 3 }, async (_app, page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await importText(
      page,
      '旧版研报.txt',
      '背景记录。'.repeat(1000) + '\n\nNVIDIA 在季度说明会上公布了架构路线。',
    )
    await importText(page, '英伟达行业观察.txt', '这是当前正在阅读的一篇文档。')
    await importText(page, '昨日气象观测记录.txt', '晴朗微风，气温适宜。')
    await setLibraryAppearance(page)

    const search = await searchLibrary(page, '当前正在阅读')
    await search.locator('[data-library-result="local_doc"]').click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(reader).toContainText('这是当前正在阅读的一篇文档。')

    const strip = page.getByTestId('context-recall-strip')
    await expect(strip).toBeVisible()
    await page.getByTestId('context-recall-toggle').click()
    await expect(strip).toContainText('旧版研报')
    await expect(strip).toContainText('NVIDIA 在季度说明会上公布了架构路线')
    await expect(strip.locator('[data-library-alias]')).toContainText('NVIDIA')
    await expect(strip).not.toContainText('英伟达行业观察')
    await page.screenshot({ path: info.outputPath('recall.png'), animations: 'disabled' })

    await strip.getByRole('button', { name: /旧版研报/ }).click()
    await expect(reader).toContainText('NVIDIA 在季度说明会上公布了架构路线。')

    const unrelated = await searchLibrary(page, '晴朗微风')
    await unrelated.locator('[data-library-result="local_doc"]').click()
    await expect(reader).toContainText('晴朗微风，气温适宜。')
    await expect(reader.locator('h1')).toContainText('昨日气象观测记录')
    await page.evaluate(async () => {
      const api = (window as unknown as { glassNewsDesktop: { r34: { queryContextRecall(i: Record<string, unknown>): Promise<unknown> } } }).glassNewsDesktop
      await api.r34.queryContextRecall({ headline: '昨日气象观测记录', limit: 6 })
    })
    await expect(strip).toHaveCount(0)
    expect(errors).toEqual([])
  })
})
