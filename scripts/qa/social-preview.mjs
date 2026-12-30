// node scripts/qa/social-preview.mjs
// 用 docs/assets/screenshot-realtime.png 生成 1280×640 的仓库社交预览图。上传到 GitHub 仓库设置需手动操作。
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const data = (path, type) => `data:${type};base64,${readFileSync(path).toString('base64')}`
const html = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0 }
  body { width: 1280px; height: 640px; overflow: hidden; background: #f6f2ea; color: #1b1a18; font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif }
  header { position: absolute; left: 64px; top: 56px; display: flex; align-items: center; gap: 16px }
  header img { width: 56px; height: 56px }
  .brand { font: 700 40px Georgia, serif; letter-spacing: -1px } .brand i { color: #2b61cc; font-style: normal }
  main { position: absolute; left: 64px; top: 186px; width: 470px }
  h1 { font: 700 58px/1.22 'Noto Serif SC', 'Source Han Serif SC', 'SimSun', serif; letter-spacing: -1px }
  p { margin-top: 26px; font-size: 23px; line-height: 1.6; color: #5b5347 }
  footer { position: absolute; left: 64px; bottom: 54px; font-size: 18px; color: #7b7061 }
  .shot { position: absolute; left: 580px; top: 70px; width: 880px; border-radius: 14px; border: 1px solid #d9d1c3; box-shadow: 0 24px 60px rgb(60 45 20 / .2) }
</style>
<header><img src="${data('build/icon.png', 'image/png')}" alt=""><div class="brand">Glass<i>/</i>News</div></header>
<main><h1>全网热点，<br>一份桌面大报</h1><p>同题对照，沉浸精读，收进自己的资料库。</p></main>
<footer>Windows · macOS · Linux · MIT</footer>
<img class="shot" src="${data('docs/assets/screenshot-realtime.png', 'image/png')}" alt="">`

const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } })
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'docs/assets/social-preview.png' })
  if (process.argv.includes('--banners')) {
    await page.setContent(['light', 'dark'].map((theme) =>
      `<div style="padding:20px;background:${theme === 'dark' ? '#0d1117' : '#fff'}"><img src="${data(`docs/assets/hero-banner-${theme}.svg`, 'image/svg+xml')}"></div>`).join(''))
    await page.screenshot({ path: 'artifacts/r44/w6-shots/banners.png' })
  }
} finally { await browser.close() }
