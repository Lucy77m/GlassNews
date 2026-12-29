import { describe, expect, it } from 'vitest'
import { compileLibraryTerms, findLibraryNames, matchLibraryFields } from '../../electron/backend/library-match'

// Fixed names and counterexamples, independent of lexicon enumeration.
const pairs = [
  ['英伟达', 'NVIDIA'], ['台积电', 'TSMC'], ['深度求索', 'DeepSeek'], ['通义千问', 'Qwen'],
  ['黄仁勋', 'Jensen Huang'], ['美联储', 'Federal Reserve'], ['世界银行', 'World Bank'],
  ['腾讯', 'Tencent'], ['微信', 'WeChat'], ['华为', 'Huawei'], ['鸿蒙', 'HarmonyOS'],
  ['字节跳动', 'ByteDance'], ['抖音', 'Douyin'], ['谷歌', 'Google'], ['微软', 'Microsoft'],
  ['比亚迪', 'BYD'], ['任天堂', 'Nintendo'], ['高通', 'Qualcomm'], ['骁龙', 'Snapdragon'],
  ['联合国', 'United Nations'], ['哈佛商学院', 'Harvard Business School'],
  ['贝拉克·奥巴马', 'Barack Obama'], ['阿尔伯特·爱因斯坦', 'Albert Einstein'],
  ['亚马逊云计算服务', 'Amazon Web Services'], ['苹果公司', 'Apple Inc.'],
] as const

const hazards = [
  ['腾讯', 'WeChat'], ['华为', 'HarmonyOS'], ['鸿蒙', 'Huawei'], ['字节跳动', 'Douyin'],
  ['美联储', 'Jerome Powell'], ['鲍威尔', 'Federal Reserve'], ['谷歌', 'Alphabet'],
  ['高通', 'Snapdragon'], ['任天堂', 'Switch 2'], ['字节', 'ByteDance'], ['小米', 'SU7'],
  ['苹果', 'apple pie'], ['亚马逊', 'AWS'], ['美国', 'us'], ['欧盟', 'EU'],
  ['英伟达', 'notNVIDIA'], ['台积电', 'TSMC2'], ['台积电', 'x_tsmc'], ['比亚迪', 'BYDesign'],
  ['奥特曼', 'Sam Altman'], ['油价', 'oil tankers'], ['星舰', 'SpaceX'], ['智谱', 'GLM'],
  ['奥斯卡', 'Oscar'], ['GPT-5', 'GPT-6'], ['ChatGPT', 'OpenAI'],
] as const

function match(input: string, body: string, aliases = true) {
  return matchLibraryFields(compileLibraryTerms(input.split(' '), aliases), [['body', body]], true)
}

describe('R36 · offline bilingual name retrieval', () => {
  it.each(pairs)('%s ↔ %s, literal spellings stay distinct from aliases', (zh, en) => {
    for (const [from, to] of [[zh, en], [en, zh]]) {
      expect(match(from!, '记录：' + to + ' 发布')).toMatchObject([{ query: from, term: to, field: 'body', viaAlias: true }])
      expect(match(from!, '记录：' + to + ' 发布', false)).toEqual([])
      expect(match(from!, from!, false).every((m) => !m.viaAlias)).toBe(true)
      expect(match(from!, from!, false).length).toBeGreaterThan(0)
    }
  })

  it.each(hazards)('%s must not retrieve %s', (from, to) => {
    expect(match(from, to)).toEqual([])
  })

  it('uses the spelling in the document and never counts aliases twice', () => {
    expect(match('英伟达 NVIDIA', 'nVidia 与 NVIDIA')).toMatchObject([{ term: 'nVidia' }])
    expect(match('英伟达', 'NVIDIA 与英伟达')).toMatchObject([{ query: '英伟达', term: '英伟达', viaAlias: false }])
    expect(match('英伟达 NVIDIA', 'NVIDIA', false)).toEqual([])
    expect(match('NVIDIA', 'nVidia')).toMatchObject([{ term: 'nVidia', viaAlias: false }])
    expect(match('英伟达', 'NVIDIA_foo NVIDIA 方案')).toMatchObject([{ term: 'NVIDIA' }])
  })

  it('keeps literal input and longest non-overlapping names in context', () => {
    expect(findLibraryNames('请核对黄仁勋与英伟达的合作，问 Jensen Huang、Google 和 Federal Reserve'))
      .toEqual(['黄仁勋', '英伟达', 'Jensen Huang', 'Google', 'Federal Reserve'])
    expect(findLibraryNames('NotNvidia，字节和树上的苹果')).toEqual([])
    for (const fragment of ['%', '_', 'a+b', 'x[y]', '(x|y)', '\\', '.*', '"']) {
      expect(match(fragment, 'not a match')).toEqual([])
      expect(match(fragment, `x ${fragment} x`)).toMatchObject([{ term: fragment }])
    }
  })
})
