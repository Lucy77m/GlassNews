import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MESSAGE_BUNDLES, translate } from '@/i18n'
import { mobileA4 as zhA4 } from '@/i18n/locales/zh-CN/mobile-a4'
import { mobileA4 as enA4 } from '@/i18n/locales/en-US/mobile-a4'
import { mobileA4 as jaA4 } from '@/i18n/locales/ja-JP/mobile-a4'
import { mobileA4 as koA4 } from '@/i18n/locales/ko-KR/mobile-a4'
import {
  ensureMobileLocale,
  getMobileMessages,
  isMobileLocaleLoaded,
  translateMobile,
} from '@/mobile/i18n/mobile-i18n-loader'
import { getRuntimeLocale, setRuntimeLocale, tr } from '@/mobile/i18n/mobile-runtime'

const ROOT = resolve(process.cwd())
const LOCALES = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const
const A4_DICTS = { 'zh-CN': zhA4, 'en-US': enA4, 'ja-JP': jaA4, 'ko-KR': koA4 } as const
const HAN = /[\u4e00-\u9fff]/
const SIMPLIFIED_ONLY = new Set(
  '们这说时发后里动过对开现进种样关应实经产见观规视觉让认语请读课谁调质变边达运还选适递销锁错长门问闻队阳阴阶际陆险隐杂页顶项顺须预领题颜风飞饭验马驱优传伟伤伦伪侧俭债倾偿储儿兰养兽汉华图团园围场压壳处备复头夹奖妇娱孙审宪宽导尘层岁岛岭币帅师帐带帮广庆库废异弃张弯归录彻忆怀态总恶恼惯愿戏战户扑执扩扫扬扰抢护报拟拥拦拨择换损摄摆摇摊敌无显晓暂术机杀权极构枪枫标栏树梦检欢毁毕气汤沟沧泪泼泽洁测济浑浓涨润涩渐渔渗溃滚满滤滨灭灵灾炼烂烛烦烧热烟爱爷牵牺狮猎玛环琐畅疗疯皱纹盐监盖盘码砖础确碍离积穷窍窑窝竞笔筑筛筹签简篮篱类粮紧红约级纪纯纱纳纵纷纸纹纺线练组细织终绊绍结绕绘给络绝绞统继续维绵综绿缓编缘缝缩缴网罗罚罢职联肠肤肾肿胁胶脉脑脸腊腾舰舱艰艳艺节苍苏范茧荐荣药获营萧萨蓝虑虽衔补衬袭裤觅览计订讨训议讯记讲许论讼设访证评识诉词译试诗诚话诞询该详误诸诺谅谈谊谋谜谢谨谱贵贬贷贸费贺贼贾资赏赔赖赚赛赞赠赢赵赶跃车轨转轮软轰轻载轿较辅辆辈辉输辐辑辖辩辽迁迈违迟逊遗邮邻郁郑释针钉钓钟钢钥钩钮钱钻铁铃铅铜铝银铺链锅锋锐锚锡锣锤锦键锯镊镜闪闭闯闲闷闸闹阅阵陈雾顽顾顿颇颈频颗飘饮饰饱饲饶饼饿馆驶驾骑骗骤鲁鸡鸣鸭鸿鹅鸽鹏鹰齐齿龄龙龟',
)

function placeholders(template: string): string[] {
  return Array.from(template.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort()
}

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walkFiles(full, exts))
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full)
  }
  return out
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('Mobile Stage A4 W7 — Lazy i18n dictionaries, strict CSP, latin fonts and bundle guardrails', () => {
  it('keeps the four mobile-a4 dictionaries key-equivalent with placeholders and no untranslated Chinese', () => {
    const zhKeys = Object.keys(zhA4).sort()
    expect(zhKeys.length).toBeGreaterThan(200)
    expect(zhKeys.every((key) => key.startsWith('mobile.a4.'))).toBe(true)
    for (const locale of LOCALES) {
      const dict = A4_DICTS[locale] as Record<string, string>
      expect(Object.keys(dict).sort(), locale).toEqual(zhKeys)
      for (const key of zhKeys) {
        const value = dict[key]!
        expect(typeof value, `${locale}:${key}`).toBe('string')
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0)
        expect(placeholders(value), `${locale}:${key}`).toEqual(placeholders((zhA4 as Record<string, string>)[key]!))
        expect(MESSAGE_BUNDLES[locale][key as keyof (typeof MESSAGE_BUNDLES)['zh-CN']], `${locale}:${key}`).toBe(value)
      }
    }
    for (const key of zhKeys) {
      const en = (enA4 as Record<string, string>)[key]!
      const ja = (jaA4 as Record<string, string>)[key]!
      const ko = (koA4 as Record<string, string>)[key]!
      expect(HAN.test(en), `en-US contains CJK at ${key}: ${en}`).toBe(false)
      expect(HAN.test(ko), `ko-KR contains Han at ${key}: ${ko}`).toBe(false)
      for (const ch of ja) {
        expect(SIMPLIFIED_ONLY.has(ch), `ja-JP contains simplified form ${ch} at ${key}: ${ja}`).toBe(false)
      }
    }
    for (const key of ['mobile.a4.smartChannels.title', 'mobile.a4.rules.title', 'mobile.a4.lan.title', 'mobile.a4.onboarding.title']) {
      expect((enA4 as Record<string, string>)[key]).not.toBe((zhA4 as Record<string, string>)[key])
      expect((jaA4 as Record<string, string>)[key]).not.toBe((zhA4 as Record<string, string>)[key])
      expect((koA4 as Record<string, string>)[key]).not.toBe((zhA4 as Record<string, string>)[key])
    }
    expect(translate('zh-CN', 'mobile.a4.smartChannels.streamMeta', { matched: 2, evaluated: 9, time: '10:00' })).toContain('2')
    expect(translate('en-US', 'mobile.a4.smartChannels.streamMeta', { matched: 2, evaluated: 9, time: '10:00' })).toContain('9')
    expect((enA4 as Record<string, string>)['mobile.a4.smartChannels.title']).toBe('Smart channels')
  })

  it('lazy-loads en-US / ja-JP / ko-KR dictionaries on the mobile runtime without bundling them into zh-CN', async () => {
    const loaderSource = readFileSync(join(ROOT, 'src/mobile/i18n/mobile-i18n-loader.ts'), 'utf8')
    expect(loaderSource).toContain("import { zhCN } from '@/i18n/locales/zh-CN'")
    expect(loaderSource).toMatch(/import\('@\/i18n\/locales\/en-US'\)/)
    expect(loaderSource).toMatch(/import\('@\/i18n\/locales\/ja-JP'\)/)
    expect(loaderSource).toMatch(/import\('@\/i18n\/locales\/ko-KR'\)/)
    expect(loaderSource).not.toContain("from '@/i18n/locales/en-US'")
    expect(loaderSource).not.toContain("from '@/i18n/locales/ja-JP'")
    expect(loaderSource).not.toContain("from '@/i18n/locales/ko-KR'")

    expect(isMobileLocaleLoaded('zh-CN')).toBe(true)
    expect(isMobileLocaleLoaded('en-US')).toBe(false)
    expect(getMobileMessages('en-US')['mobile.a4.smartChannels.title']).toBe((zhA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
    await ensureMobileLocale('en-US')
    expect(isMobileLocaleLoaded('en-US')).toBe(true)
    expect(getMobileMessages('en-US')['mobile.a4.smartChannels.title']).toBe((enA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
    expect(translateMobile('en-US', 'mobile.a4.smartChannels.streamMeta', { matched: 3, evaluated: 7, time: '09:30' })).toContain('3')
    await ensureMobileLocale('ja-JP')
    await ensureMobileLocale('ko-KR')
    expect(isMobileLocaleLoaded('ja-JP')).toBe(true)
    expect(isMobileLocaleLoaded('ko-KR')).toBe(true)
    expect(getMobileMessages('ja-JP')['mobile.a4.smartChannels.title']).toBe((jaA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
    expect(getMobileMessages('ko-KR')['mobile.a4.smartChannels.title']).toBe((koA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
    expect(translateMobile('ko-KR', 'mobile.a4.smartChannels.sources', { count: 4 })).toContain('4')

    setRuntimeLocale('en-US')
    expect(getRuntimeLocale()).toBe('en-US')
    expect(tr('mobile.a4.smartChannels.title')).toBe((enA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
    setRuntimeLocale('zh-CN')
    expect(tr('mobile.a4.smartChannels.title')).toBe((zhA4 as Record<string, string>)['mobile.a4.smartChannels.title'])
  })

  it('enforces strict CSP, latin-only woff2 fonts, lazy routes, manual chunks and zero glass hosts', () => {
    const html = readFileSync(join(ROOT, 'mobile/index.html'), 'utf8')
    const cspMatch = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)
    expect(cspMatch).not.toBeNull()
    const csp = cspMatch![1]!
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).not.toContain("'unsafe-eval'")
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-src 'none'")
    expect(csp).toContain("connect-src 'self'")
    expect(csp).toContain("img-src 'self' data: blob: https:")
    expect(csp).toContain("media-src 'self' blob: https:")
    expect(csp).toContain("font-src 'self' data:")
    expect(csp).not.toContain('http://')

    const viteConfig = readFileSync(join(ROOT, 'vite.mobile.config.ts'), 'utf8')
    expect(viteConfig).toContain('const FORBIDDEN_MOBILE_IMPORTS = [/^electron(\\/|$)/, /^linkedom(\\/|$)/, /^node:/]')
    expect(viteConfig).toContain('mobilePortabilityGuardPlugin')
    expect(viteConfig).toContain('mobileCspDevPlugin')
    expect(viteConfig).toContain('apply: \'serve\'')
    expect(viteConfig).toContain("return 'vendor-react'")
    expect(viteConfig).toContain("return 'vendor-capacitor'")
    expect(viteConfig).toContain("return 'vendor-icons'")
    expect(viteConfig).toContain("return 'vendor-text'")
    expect(viteConfig).toContain("outDir: resolve(import.meta.dirname, 'dist-mobile')")

    const mainTsx = readFileSync(join(ROOT, 'src/mobile/main.tsx'), 'utf8')
    expect(mainTsx).toContain("import './mobile-fonts.css'")
    expect(mainTsx).not.toContain('@fontsource')
    const fontsCss = readFileSync(join(ROOT, 'src/mobile/mobile-fonts.css'), 'utf8')
    expect((fontsCss.match(/@font-face/g) ?? []).length).toBe(8)
    expect(fontsCss).not.toMatch(/\.woff['")]/)
    expect(fontsCss).not.toContain('noto-sans-sc')
    expect((fontsCss.match(/format\('woff2'\)/g) ?? []).length).toBe(8)

    const router = readFileSync(join(ROOT, 'src/mobile/views/MobileMainRouter.tsx'), 'utf8')
    expect((router.match(/lazy\(\(\) =>/g) ?? []).length).toBeGreaterThanOrEqual(16)
    expect(router).toContain('<Suspense')
    expect(router).toContain("import('./MobileSmartChannelsView')")
    expect(router).toContain("import('./MobileRulesView')")
    expect(router).toContain("import('./MobileReaderView')")
    const app = readFileSync(join(ROOT, 'src/mobile/MobileApp.tsx'), 'utf8')
    expect(app).toContain('!ws.settings.onboardingCompleted')
    expect(app).toContain('<MobileOnboardingModal')

    const tabBar = readFileSync(join(ROOT, 'src/mobile/views/MobileTabBar.tsx'), 'utf8')
    const tabIds = Array.from(tabBar.matchAll(/\{\s*id:\s*'([a-z]+)'/g), (match) => match[1])
    expect(tabIds).toEqual(['hot', 'channels', 'library', 'settings'])
    expect(tabBar).toContain('grid-cols-4')
  })

  it('keeps src/mobile free of dangerous HTML, executable localStorage, confirm, blank links, raw hex and sub-12px fonts', () => {
    const files = walkFiles(join(ROOT, 'src/mobile'), ['.ts', '.tsx', '.css'])
    expect(files.length).toBeGreaterThan(100)
    for (const file of files) {
      const stripped = stripComments(readFileSync(file, 'utf8'))
      expect(stripped, `dangerouslySetInnerHTML in ${file}`).not.toContain('dangerouslySetInnerHTML')
      expect(stripped, `mock import in ${file}`).not.toContain('@/data/mock')
      expect(stripped, `liquid-glass in ${file}`).not.toContain('liquid-glass')
      expect(stripped, `glassNewsDesktop in ${file}`).not.toContain('glassNewsDesktop')
      expect(stripped, `data-glass-host in ${file}`).not.toContain('data-glass-host')
      expect(stripped, `window.confirm in ${file}`).not.toMatch(/\bwindow\.confirm\b/)
      expect(stripped, `localStorage in ${file}`).not.toMatch(/\blocalStorage\b/)
      expect(stripped, `raw hex color in ${file}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(stripped, `sub-12px font in ${file}`).not.toMatch(/\btext-\[(?:[1-9]|1[01])px\]/)
      expect(stripped, `blank target link in ${file}`).not.toMatch(/<a\b[^>]*target=/)
      expect(stripped, `node/electron import in ${file}`).not.toMatch(/from\s+['"](?:electron|node:)/)
    }
    const mobileCss = readFileSync(join(ROOT, 'src/mobile/mobile.css'), 'utf8')
    expect(mobileCss).toContain('.gn-mobile-touch')
    expect(mobileCss).toContain('min-height: 44px')
    expect(mobileCss).toContain('min-width: 44px')
    expect(mobileCss).toContain('overflow-y: auto')
    expect(mobileCss).toContain(".gn-adaptive-phone-root[data-hidden='true']")

    const lineCount = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').split(/\r?\n/).length
    expect(lineCount('src/mobile/MobileApp.tsx')).toBeLessThanOrEqual(350)
    expect(lineCount('src/mobile/views/MobileReaderView.tsx')).toBeLessThanOrEqual(450)
    expect(lineCount('electron/main.ts')).toBeLessThanOrEqual(350)
    expect(readFileSync(join(ROOT, 'electron/main.ts'), 'utf8')).not.toContain('lan-transfer')
    expect(readFileSync(join(ROOT, 'electron/ipc/index.ts'), 'utf8')).toContain('registerLanTransferIpc(ctx)')
    expect(readdirSync(join(ROOT, 'plans')).sort()).toEqual(['CURRENT.md', 'SPEC.md', 'archive'])

    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      scripts: Record<string, string>
    }
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@capacitor-community/sqlite',
      '@capacitor/app',
      '@capacitor/browser',
      '@capacitor/core',
      '@capacitor/filesystem',
      '@capacitor/haptics',
      '@capacitor/network',
      '@capacitor/share',
      '@capacitor/splash-screen',
      '@capacitor/status-bar',
      '@fontsource/inter',
      '@fontsource/newsreader',
      '@mozilla/readability',
      '@noble/hashes',
      '@ui-sdk/core',
      '@ui-sdk/react',
      'electron-updater',
      'linkedom',
      'lucide-react',
      'postal-mime',
      'react',
      'react-dom',
      'unpdf',
    ])
    expect(pkg.scripts['verify:mobile:a4']).toContain('tests/mobile-a4-a3-bugfixes-and-wiring.test.ts')
    expect(pkg.scripts['verify:mobile:a4']).toContain('tests/mobile-a4-desktop-lan-server.test.ts')
    expect(pkg.scripts['build:mobile:release']).toContain('scripts/build-android-release.ps1')
    expect(readFileSync(join(ROOT, 'playwright.mobile.config.ts'), 'utf8')).toContain("'mobile-a4.spec.ts'")
  })
})
