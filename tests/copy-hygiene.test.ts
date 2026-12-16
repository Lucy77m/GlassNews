import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { zhCN } from '../src/i18n/locales/zh-CN'

const ROOT_DIR = resolve(__dirname, '..')
const SRC_DIR = join(ROOT_DIR, 'src')
const LIQUID_GLASS_DIR = join(SRC_DIR, 'components', 'liquid-glass')
const PROBE_FILE = join(SRC_DIR, 'lib', 'liquid-glass-probe.ts')

const BANNED_COPY_TERMS: string[] = [
  // 旧视图与副本/游戏词
  '热点脉搏',
  '红蓝圆桌',
  '群体沙盒',
  '复盘账本',
  '时间胶囊',
  '预测胶囊',
  '封存',
  '投喂',
  '已应验',
  '已证伪',
  '待复盘',
  '冷面怀疑派',
  '开源史观察官',
  '周期复盘官',
  '卖方风控裁判',
  '数字产线导演',
  '吃瓜受众',
  '考据党',
  '个人效能极客',
  '群落',
  '海外团队 Lead',
  '企业研发安全官',
  // AI 腔与旧造词
  '阅读处方',
  '双侧对撞',
  '原位光学视角透镜',
  '行间呼吸感',
  '严格守恒',
  '锚定信源',
  '事实锚点',
  '信源锚点',
  '版面校样',
  '版面实时校样台',
  '验真',
  '工具治理',
  'VOL. 01',
  'Round 1',
  'Round 2',
  '· PROOF',
  // 外露开发与实现词
  '· BYOK',
  'BYOK ',
  'What-If',
  'Milestone ',
  'GPL/AGPL',
  '/api/proxy/image',
  'globalShortcut',
  '2D Canvas',
  'Live Wire',
  'Obsidian Markdown',
  'Obsidian .md',
  'OpenAI 兼容网关',
  'Pulse 默认',
  'Swarm 液态',
  'CSS zoom',
  'T+0h',
  'T+6h',
  'T+24h',
  'T+48h',
  'T+72h',
  'Electron 窗口',
  'Electron settings.json',
  'safeStorage 硬件加密',
  '无效的 Provider',
]

// Terms that are valid in TS type annotations, imports, or DOM probe selectors,
// but must never appear in user-facing JSX text or non-import string literals.
const BANNED_IN_USER_TEXT: string[] = [
  'TopicCluster',
  'controls/Switch',
  'controls/*',
  '[data-glass-host]',
  'Watchlist',
  'TopicSnapshot',
  'TopicChange',
  'PredictionReview',
]

function collectTargetFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (full === LIQUID_GLASS_DIR) continue
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectTargetFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function extractUserFacingText(sourceWithoutComments: string, isTsx: boolean): string {
  const withoutImports = sourceWithoutComments
    .split(/\r?\n/)
    .filter((line) => !/^\s*(import|export)\b.*\bfrom\b/.test(line))
    .join('\n')

  const chunks: string[] = []
  for (const m of withoutImports.matchAll(/'((?:\\.|[^'\\\r\n])*)'|"((?:\\.|[^"\\\r\n])*)"|`((?:\\.|[^`\\])*)`/g)) {
    chunks.push(m[1] ?? m[2] ?? m[3] ?? '')
  }
  if (isTsx) {
    for (const m of withoutImports.matchAll(/<[A-Za-z0-9_.]+(?:\s[^<>]*)?>([^<{]+)</g)) {
      chunks.push(m[1])
    }
  }
  return chunks.join('\n')
}

describe('UI copy hygiene & restraint guard', () => {
  it('contains zero banned jargon, RPG terms, or leaked engineering words in app copy', () => {
    const files = [
      ...collectTargetFiles(SRC_DIR),
      join(ROOT_DIR, 'electron', 'settings-service.ts'),
    ]

    const violations: string[] = []
    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const term of BANNED_COPY_TERMS) {
        if (code.includes(term)) {
          violations.push(`${relative(ROOT_DIR, file)} -> "${term}"`)
        }
      }

      if (file !== PROBE_FILE) {
        const userText = extractUserFacingText(code, file.endsWith('.tsx'))
        for (const term of BANNED_IN_USER_TEXT) {
          if (userText.includes(term)) {
            violations.push(`${relative(ROOT_DIR, file)} -> "${term}"`)
          }
        }
      }
    }

    expect(violations).toEqual([])
  })

  it('preserves explicit synthetic-simulation disclosure in SwarmView and InterviewDrawer', () => {
    const swarmView = readFileSync(join(SRC_DIR, 'views', 'swarm', 'SwarmView.tsx'), 'utf8')
    const interviewDrawer = readFileSync(
      join(SRC_DIR, 'components', 'drawers', 'InterviewDrawer.tsx'),
      'utf8',
    )

    expect(zhCN['aiDesk.simulationDeductionUnrealSpeech']).toBe('模拟推演 · 非真实发言')
    expect(swarmView).toContain("t('aiDesk.simulationDeductionUnrealSpeech')")
    expect(interviewDrawer).toContain("t('modals.simulatedDeductionNotRealSpeech')")
  })

  it('keeps zero fake refresh or demo banner strings in desktop production shell and front page', () => {
    const appSource = readFileSync(join(SRC_DIR, 'app', 'App.tsx'), 'utf8')
    const pulseSource = readFileSync(join(SRC_DIR, 'views', 'pulse', 'PulseView.tsx'), 'utf8')
    const railSource = readFileSync(join(SRC_DIR, 'views', 'pulse', 'LiveWireRail.tsx'), 'utf8')
    const helpSource = readFileSync(join(SRC_DIR, 'components', 'modals', 'HelpGlossaryModal.tsx'), 'utf8')

    expect(appSource).not.toContain('模拟拉取更新')
    expect(pulseSource).not.toContain('模拟拉取更新')
    expect(railSource).not.toContain('模拟拉取更新')
    expect(railSource).not.toContain('演示模式 · 生成增量变化')
    expect(helpSource).not.toContain('当前演示期使用本地预设示例数据')
  })
})
