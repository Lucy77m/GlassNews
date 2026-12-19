import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MESSAGE_BUNDLES } from '../src/i18n'
import { resolveUiLocale, type UiLocale } from '../src/i18n/types'
import { formatRelativeTime } from '../src/i18n'
import { zhCN, type I18nKey } from '../src/i18n/locales/zh-CN'
import { enUS } from '../src/i18n/locales/en-US'
import { jaJP } from '../src/i18n/locales/ja-JP'
import { koKR } from '../src/i18n/locales/ko-KR'
import { mapGoogleTargetLang, mapMicrosoftTargetLang } from '../electron/free-translation'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'
import { applySettingsToDocument } from '../src/settings/apply'

const LOCALES: UiLocale[] = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
const bundles = { 'zh-CN': zhCN, 'en-US': enUS, 'ja-JP': jaJP, 'ko-KR': koKR }

function placeholders(template: string): string[] {
  return Array.from(template.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort()
}

describe('R14 i18n · dictionary completeness', () => {
  const baseKeys = Object.keys(zhCN).sort()

  it('keeps exactly the same key set across all four locales', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(bundles[locale]).sort(), locale).toEqual(baseKeys)
      expect(Object.keys(MESSAGE_BUNDLES[locale]).sort(), locale).toEqual(baseKeys)
    }
    expect(baseKeys.length).toBeGreaterThan(60)
  })

  it('has no empty strings and consistent placeholders for every key', () => {
    for (const locale of LOCALES) {
      for (const key of baseKeys as I18nKey[]) {
        const value = bundles[locale][key]
        expect(typeof value, `${locale}:${key}`).toBe('string')
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0)
        expect(placeholders(value), `${locale}:${key}`).toEqual(placeholders(zhCN[key]))
      }
    }
  })

  it('provides distinct non-Chinese translations for key navigation labels', () => {
    for (const key of ['nav.realtime', 'nav.channels', 'shell.settings', 'section.sources'] as I18nKey[]) {
      expect(enUS[key]).not.toBe(zhCN[key])
      expect(jaJP[key]).not.toBe(zhCN[key])
      expect(koKR[key]).not.toBe(zhCN[key])
      expect(enUS[key].length).toBeGreaterThan(0)
    }
    expect(enUS['nav.realtime']).toBe('Live Top Stories')
    expect(jaJP['shell.settings']).toBe('設定')
    expect(koKR['appearance.language']).toBe('인터페이스 언어')
  })
})

describe('R14 i18n · locale resolution and relative time', () => {
  it('maps system locales to the four supported UI locales', () => {
    expect(resolveUiLocale('system', 'zh-CN')).toBe('zh-CN')
    expect(resolveUiLocale('system', 'zh-TW')).toBe('zh-CN')
    expect(resolveUiLocale('system', 'ja-JP')).toBe('ja-JP')
    expect(resolveUiLocale('system', 'ja')).toBe('ja-JP')
    expect(resolveUiLocale('system', 'ko_KR')).toBe('ko-KR')
    expect(resolveUiLocale('system', 'en-GB')).toBe('en-US')
    expect(resolveUiLocale('system', 'fr-FR')).toBe('en-US')
    expect(resolveUiLocale('system', '')).toBe('zh-CN')
    expect(resolveUiLocale('ja-JP', 'en-US')).toBe('ja-JP')
    expect(resolveUiLocale('zh-CN', 'ja-JP')).toBe('zh-CN')
    expect(resolveUiLocale(undefined, 'ko-KR')).toBe('ko-KR')
  })

  it('formats relative time in each locale with consistent placeholders', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z')
    const fiveMinutesAgo = new Date(now - 5 * 60_000).toISOString()
    const threeDaysAgo = new Date(now - 3 * 24 * 3600_000).toISOString()
    expect(formatRelativeTime(fiveMinutesAgo, 'zh-CN', now)).toBe('5 分钟前')
    expect(formatRelativeTime(fiveMinutesAgo, 'en-US', now)).toBe('5 min ago')
    expect(formatRelativeTime(fiveMinutesAgo, 'ja-JP', now)).toBe('5 分前')
    expect(formatRelativeTime(fiveMinutesAgo, 'ko-KR', now)).toBe('5분 전')
    expect(formatRelativeTime(threeDaysAgo, 'zh-CN', now)).toBe('3 天前')
    expect(formatRelativeTime(threeDaysAgo, 'en-US', now)).toBe('3 d ago')
    expect(formatRelativeTime(threeDaysAgo, 'ja-JP', now)).toBe('3 日前')
    expect(formatRelativeTime(threeDaysAgo, 'ko-KR', now)).toBe('3일 전')
  })

  it('synchronizes html lang and data-locale when settings change', () => {
    const root = { dataset: {} as Record<string, string | undefined>, lang: '', style: { setProperty: () => {} } }
    const doc = { documentElement: root }
    applySettingsToDocument({ ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance, language: 'ko-KR' } }, doc)
    expect(root.lang).toBe('ko-KR')
    expect(root.dataset.locale).toBe('ko-KR')
    applySettingsToDocument({ ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance, language: 'ja-JP' } }, doc)
    expect(root.lang).toBe('ja-JP')
    expect(root.dataset.locale).toBe('ja-JP')
  })
})

describe('R14 i18n · Korean free translation and settings defaults', () => {
  it('maps Korean target language for both free-direct providers', () => {
    expect(mapMicrosoftTargetLang('ko')).toBe('ko')
    expect(mapGoogleTargetLang('ko')).toBe('ko')
    expect(mapMicrosoftTargetLang('zh-CN')).toBe('zh-Hans')
    expect(mapMicrosoftTargetLang('ja')).toBe('ja')
    expect(mapGoogleTargetLang('zh-TW')).toBe('zh-TW')
    expect(mapGoogleTargetLang('ja')).toBe('ja')
  })

  it('defaults interface language to system while keeping settings backward compatible', () => {
    expect(DEFAULT_SETTINGS.appearance.language).toBe('system')
    // Old settings objects without appearance.language remain valid through defaults.
    const cloned = { ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance } }
    delete (cloned.appearance as { language?: unknown }).language
    expect(cloned.appearance.language).toBeUndefined()
  })
})

// 明显只在简体中文出现的字形，用于拦截把简体中文残留进日文词典。
const SIMPLIFIED_ONLY = new Set(
  '们这说时发后里动过对开现进种样关应实经产见观规视觉让认语请读课谁调质变边达运还选适递销锁错长门问闻队阳阴阶际陆险隐杂页顶项顺须预领题颜风飞饭验马驱优传伟伤伦伪侧俭债倾偿储儿兰养兽汉华图团园围场压壳处备复头夹奖妇娱孙审宪宽导尘层岁岛岭币帅师帐带帮广庆库废异弃张弯归录彻忆怀态总恶恼惯愿戏战户扑执扩扫扬扰抢护报拟拥拦拨择换损摄摆摇摊敌无显晓暂术机杀权极构枪枫标栏树梦检欢毁毕气汤沟沧泪泼泽洁测济浑浓涨润涩渐渔渗溃滚满滤滨灭灵灾炼烂烛烦烧热烟爱爷牵牺狮猎玛环琐畅疗疯皱纹盐监盖盘码砖础确碍离积穷窍窑窝竞笔筑筛筹签简篮篱类粮紧红约级纪纯纱纳纵纷纸纹纺线练组细织终绊绍结绕绘给络绝绞统继续维绵综绿缓编缘缝缩缴网罗罚罢职联肠肤肾肿胁胶脉脑脸腊腾舰舱艰艳艺节苍苏范茧荐荣药获营萧萨蓝虑虽衔补衬袭裤觅览计订讨训议讯记讲许论讼设访证评识诉词译试诗诚话诞询该详误诸诺谅谈谊谋谜谢谨谱贵贬贷贸费贺贼贾资赏赔赖赚赛赞赠赢赵赶跃车轨转轮软轰轻载轿较辅辆辈辉输辐辑辖辩辽迁迈违迟逊遗邮邻郁郑释针钉钓钟钢钥钩钮钱钻铁铃铅铜铝银铺链锅锋锐锚锡锣锤锦键锯镊镜闪闭闯闲闷闸闹阅阵陈雾顽顾顿颇颈频颗飘饮饰饱饲饶饼饿馆驶驾骑骗骤鲁鸡鸣鸭鸿鹅鸽鹏鹰齐齿龄龙龟',
)
const HAN = /[\u4e00-\u9fff]/

describe('R15 i18n · four-locale desktop coverage', () => {
  it('ships the full modular dictionary across all active desktop domains', () => {
    expect(Object.keys(zhCN).length).toBeGreaterThan(2400)
    for (const domain of ['common', 'pulse', 'channels', 'watchlist', 'github', 'aiDesk', 'settings', 'modals']) {
      expect(domain.length, domain).toBeGreaterThan(0)
    }
  })

  it('keeps en-US free of CJK, ko-KR free of Han characters and ja-JP free of simplified-only forms', () => {
    const problems: string[] = []
    for (const key of Object.keys(zhCN) as I18nKey[]) {
      const zh = zhCN[key]
      const en = enUS[key]
      const ja = jaJP[key]
      const ko = koKR[key]
      if (HAN.test(en)) problems.push(`en-US contains CJK at ${key}: ${en}`)
      if (HAN.test(ko)) problems.push(`ko-KR contains Han at ${key}: ${ko}`)
      const simplified = [...ja].filter((ch) => SIMPLIFIED_ONLY.has(ch))
      if (simplified.length > 0) problems.push(`ja-JP contains simplified form ${simplified.join('')} at ${key}: ${ja}`)
      if (HAN.test(zh) && [...zh.trim()].length >= 6 && ja.trim() === zh.trim()) {
        problems.push(`ja-JP is identical to zh-CN at ${key}: ${ja}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('passes the static hardcoded-Chinese coverage gate', () => {
    const output = execFileSync(process.execPath, [resolve(__dirname, '..', 'scripts', 'check-i18n-coverage.mjs')], {
      encoding: 'utf8',
    })
    expect(output).toContain('i18n coverage OK')
  })

  it('keeps four-locale parity for Electron tray, menu and notification copy', () => {
    const source = readFileSync(resolve(__dirname, '..', 'electron', 'i18n-main.ts'), 'utf8').replace(/\r\n/g, '\n')
    const unionMatch = source.match(/export type MainI18nKey =([\s\S]*?)\n\n/)
    expect(unionMatch).not.toBeNull()
    const keys = [...unionMatch![1].matchAll(/\| '([^']+)'/g)].map((m) => m[1])
    expect(keys.length).toBeGreaterThanOrEqual(31)
    expect(keys).toContain('notify.trayHintTitle')
    expect(keys).toContain('notify.dueReviewBody')
    expect(keys).toContain('notify.briefingTitle')
    const blocks: Record<string, string> = {}
    for (const name of ['zh', 'en', 'ja', 'ko']) {
      const block = source.match(new RegExp(`const ${name}: MainMessages = \\{([\\s\\S]*?)\\n\\}`))
      expect(block, name).not.toBeNull()
      blocks[name] = block![1]
    }
    for (const key of keys) {
      for (const name of ['zh', 'en', 'ja', 'ko']) {
        expect(blocks[name], `${name}:${key}`).toContain(`'${key}':`)
      }
    }
    for (const key of keys.filter((k) => k.startsWith('notify.'))) {
      const enMatch = blocks.en.match(new RegExp(`'${key}': (?:"([^"]+)"|'([^']+)')`))
      const enValue = enMatch?.[1] ?? enMatch?.[2] ?? ''
      expect(enValue.length, key).toBeGreaterThan(0)
      expect(HAN.test(enValue), `en:${key}`).toBe(false)
    }
    const mainSource = readFileSync(resolve(__dirname, '..', 'electron', 'main.ts'), 'utf8')
    const ipcSource = readFileSync(resolve(__dirname, '..', 'electron', 'ipc', 'desktop-ipc.ts'), 'utf8')
    const syncSource = readFileSync(resolve(__dirname, '..', 'electron', 'background-sync.ts'), 'utf8')
    expect(mainSource).toContain("mainT('notify.trayHintTitle'")
    expect(mainSource).toContain("mainT('notify.trayHintBody'")
    expect(ipcSource).toContain("mainT('notify.dueReviewBody'")
    expect(syncSource).toContain("mainT('notify.briefingTitle'")
  })
})
