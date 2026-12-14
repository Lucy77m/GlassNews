import type { TranslationTargetLang } from '@/contracts/translation'
import { normalizeTranslationText } from '@/lib/translation-lang'

const ZH_CN_SAMPLE_TRANSLATIONS: Record<string, string> = {
  // Cluster 1: cluster-open-model (S3, S4)
  'The architectural claim is compelling; independent serving latency will be the real proof.':
    '架构方案本身很有说服力，但真正能证明实力的还是独立实测的服务端延迟。',
  'Reproducible serving recipes matter more than single-card headline throughput.':
    '可复现的服务端部署配方，比单卡宣传口径的吞吐数字更重要。',
  'Open-source serving claims draw careful verification':
    '开源推理服务降本声明引发工程界审慎复核',
  'Independent inference engineers compare headline cost numbers with reproducible vLLM / SGLang serving runs.':
    '独立推理工程师将官方公布的成本数据与可复现的 vLLM / SGLang 实测运行结果逐项对比。',
  'Benchmark methodology becomes the real story on HN':
    '评测口径与方法论成为 HN 讨论的核心焦点',
  'Comments shift quickly from raw parameter efficiency to quantization precision and production serving economics.':
    '社区评论迅速从单纯的参数效率转向压缩精度与生产环境的服务端经济性。',

  // Cluster 2: cluster-supply-chain (S7, S8)
  'The print confirms Q4 stabilization, but multiple expansion still waits on end demand.':
    '最新数据印证了 Q4 阶段的企稳态势，但估值倍数能否进一步扩张仍取决于终端需求。',
  'Without a regional channel breakdown, headline beat remains noisy.':
    '缺少分区域渠道拆分的口径下，表面的总出货超预期仍带有不少噪音。',
  'r/investing treats supply-chain beat as already priced in':
    'r/investing 普遍认为供应链数据超预期已提前计入股价',
  'Top-voted threads view the print as confirmation of Q4 inventory restocking rather than a fresh valuation catalyst.':
    '高赞讨论将数据视为 Q4 库存回补节奏的确认，而非推动估值重估的新催化剂。',
  'Desk analysts flag missing regional split in the release':
    '买方分析团队指出本次公告缺少分区域出货拆分数据',
  'Sell-side notes warn headline shipment figures omit North America vs Asia channel breakdown.':
    '卖方研报提醒，总体出货数字未列明北美与亚洲渠道的细分拆解。',

  // Cluster 3: cluster-defaults (S11, S12)
  'Useful automation still needs explicit opt-out toggles and readable audit logs.':
    '再好用的自动化功能，也仍然需要清晰的一键退出开关和可读的审计日志。',
  'The feature itself is solid; clearer admin defaults would settle most complaints.':
    '功能本身很扎实；只要把管理员默认策略说明写清楚，绝大多数质疑都能平息。',
  'Engineering leads ask for explicit opt-out and audit logs':
    '工程团队负责人呼吁提供明确退出开关与审计日志',
  'Thread replies praise the DX velocity gains while requesting policy locks and transparent enterprise audit trails.':
    '讨论串中开发者肯定了 DX 效率提升，同时要求补齐策略锁定与透明的企业级审计追踪。',
  'Rollout backlash centers on defaults rather than the tool':
    '上线风波争议集中在默认开关设计而非工具本身',
  'Maintainers acknowledge the workflow speedup and argue clearer documentation resolves most admin friction.':
    '维护团队认可工作流提速效果，并表示补齐清晰的权限文档即可化解大多数管理摩擦。',

  // Cluster 4: cluster-creator-tools (S15, S16)
  'Local workflow speed is a clear win; commercial licensing is the next milestone.':
    '本地工作流的速度优势已经很明确；商业授权规范落地将是下一个关键节点。',
  'The real moat is frictionless pipeline integration, not isolated benchmark clips.':
    '真正的护城河在于顺滑接入现有制作管线，而不是孤立的演示片段。',
  'Indie creators ship fast local pipelines in public':
    '独立创作者公开展示高速本地端侧创作工作流',
  'Demo reels gain strong traction while commercial licensing terms and export metadata standards remain open.':
    '实测演示视频获得广泛传播，但商用授权条款与导出元数据标准仍待行业明确。',
  'Pipeline integration beats raw model generation speed':
    '工作流管线整合能力比单纯生成速度更具壁垒',
  'Practitioners note timeline hooks, batch presets, and non-destructive export form the actual moat.':
    '一线从业者指出，时间轴联动、批量预设与无损导出能力才是产品真正的护城河。',
}

const NORMALIZED_SAMPLES = new Map<string, string>(
  Object.entries(ZH_CN_SAMPLE_TRANSLATIONS).map(([source, translated]) => [
    normalizeTranslationText(source),
    translated,
  ]),
)

export function lookupSampleTranslation(
  text: string,
  targetLang: TranslationTargetLang,
): { translatedText: string; engineLabel: string; origin: 'sample' } | null {
  if (targetLang !== 'zh-CN') return null
  const hit = NORMALIZED_SAMPLES.get(normalizeTranslationText(text))
  if (!hit) return null
  return {
    translatedText: hit,
    engineLabel: '示例译文',
    origin: 'sample',
  }
}
