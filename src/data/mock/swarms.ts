import type { SwarmCohortSnapshot, SwarmSimulation } from '@/contracts/glassnews'
import { normalizeCohortShares } from '@/lib/swarm-engine'

type DomainSwarmSpec = {
  clusterId: string
  agentCount: number
  estimatedTokens: number
  variables: SwarmSimulation['variables']
  cohortDefs: Array<{
    name: string
    baseShare: number
    baseSentiment: number
    narrativeEarly: string
    narrativeLate: string
  }>
  postsByHour: (hour: number) => SwarmCohortSnapshot['syntheticPosts']
  executiveBrief: string
}

const DOMAIN_SPECS: DomainSwarmSpec[] = [
  {
    clusterId: 'cluster-open-model',
    agentCount: 48,
    estimatedTokens: 18600,
    variables: [
      {
        id: 'cluster-open-model-v1',
        label: '团队 6 小时内开源全并发 vLLM 压测脚本',
        isPreset: true,
        active: false,
        impactSummary: '底层技术关注者疑虑下降，中外情绪趋于温和合流',
      },
      {
        id: 'cluster-open-model-v2',
        label: '独立云厂商测出高压并发尾延迟翻倍',
        isPreset: true,
        active: false,
        impactSummary: '质疑声音占上风，泛讨论人群快速退出热议',
      },
      {
        id: 'cluster-open-model-v3',
        label: '多家本地端侧桌面应用连夜集成镜像',
        isPreset: true,
        active: false,
        impactSummary: '应用开发者声量放大，围绕消费级显卡实测展开',
      },
    ],
    cohortDefs: [
      { name: '底层技术关注者', baseShare: 26, baseSentiment: -0.08, narrativeEarly: '先查 batch=1 与 KV 量化精度边界', narrativeLate: '独立服务端跑通后才认账降本' },
      { name: '应用开发者', baseShare: 24, baseSentiment: 0.34, narrativeEarly: '关注本地 24G 显存能不能跑动长文', narrativeLate: '已开始测接入现有工作流延迟' },
      { name: '泛讨论人群', baseShare: 20, baseSentiment: 0.28, narrativeEarly: '被低成本海报吸引，先转发看热闹', narrativeLate: '等一线评测出直观对比结论' },
      { name: '海外工程社区', baseShare: 18, baseSentiment: 0.04, narrativeEarly: '对照 SGLang 基线核算单位 token 账', narrativeLate: '关注生态兼容性与协议细节' },
      { name: '理性观望方', baseShare: 12, baseSentiment: -0.02, narrativeEarly: '暂不换模型底座，等首周补丁稳定', narrativeLate: '对比托管 API 账单再决定迁移' },
    ],
    postsByHour: (hour) => [
      {
        id: `open-${hour}-1`,
        personaId: 'p-open-1',
        personaName: '阿澄 · 推理内核工程师',
        cohortName: '底层技术关注者',
        content:
          hour >= 24
            ? '我们把并发压到 32 路重测了 KV 缓存命中率，显存确有 27% 节余，但长序列 TTFT 波动比海报值高 18%。'
            : '已拉取权重准备跑 128K 压力矩阵，重点看 16 并发以上是否出现明显吞吐折损。',
        isSynthetic: true,
      },
      {
        id: `open-${hour}-2`,
        personaId: 'p-open-2',
        personaName: 'Lin · 桌面客户端作者',
        cohortName: '应用开发者',
        content:
          hour >= 12
            ? '端侧个人用户体感比服务器并发更直观：笔记本本地加载长研报的时间少了一半。'
            : '正在把新权重塞进测试版侧栏插件里，如果内存稳定今晚就可以发内测。',
        isSynthetic: true,
      },
    ],
    executiveBrief:
      '基准趋势显示：讨论前 12 小时受海报降本情绪推动上扬，+24 小时进入并发口径拆解拐点；若无独立压测脚本，情绪将温和回落至中性分化区间。',
  },
  {
    clusterId: 'cluster-supply-chain',
    agentCount: 40,
    estimatedTokens: 15200,
    variables: [
      {
        id: 'cluster-supply-chain-v1',
        label: '大行追加披露北美与亚太分区域出货增长',
        isPreset: true,
        active: false,
        impactSummary: '确认非纯备货囤积，机构资金情绪转为积极',
      },
      {
        id: 'cluster-supply-chain-v2',
        label: '下游整机厂传出下月削减模组备货指引',
        isPreset: true,
        active: false,
        impactSummary: '短线接力资金离场，市场转向防守定价',
      },
      {
        id: 'cluster-supply-chain-v3',
        label: '连续三日成交额维持放量区间',
        isPreset: true,
        active: false,
        impactSummary: '趋势跟随群体占比扩大，消化前期获利盘',
      },
    ],
    cohortDefs: [
      { name: '基本面机构研究员', baseShare: 24, baseSentiment: 0.12, narrativeEarly: '核对排产与渠道库存去化天数', narrativeLate: '等待分区域增速确认盈利上修' },
      { name: '短线博弈资金', baseShare: 25, baseSentiment: -0.14, narrativeEarly: '防前期涨多兑现，紧盯高换手承接', narrativeLate: '若量能跌破均线优先降仓观望' },
      { name: '海外配置观察员', baseShare: 18, baseSentiment: 0.02, narrativeEarly: '将其视为已定价的四季度企稳信号', narrativeLate: '对比同业估值折溢价再配权重' },
      { name: '产业链一线采购', baseShare: 19, baseSentiment: 0.18, narrativeEarly: '上游交期确实拉长，备库节奏偏稳', narrativeLate: '终端真实动销比订单排期更诚实' },
      { name: '空仓持币观望者', baseShare: 14, baseSentiment: -0.06, narrativeEarly: '等第二个月数据连续验证再动手', narrativeLate: '箱体震荡区间不追日内波动' },
    ],
    postsByHour: (hour) => [
      {
        id: `fin-${hour}-1`,
        personaId: 'p-fin-1',
        personaName: '季安 · 电子产业链研究员',
        cohortName: '基本面机构研究员',
        content:
          hour >= 24
            ? '交叉验证了两家封装厂排期，下月稼动率维持 82% 左右，支持企稳判断但尚不足以喊全面反转。'
            : '先拆解公告口径里是否混入关税前移囤货，晚间再跟进北美渠道库存比。',
        isSynthetic: true,
      },
      {
        id: `fin-${hour}-2`,
        personaId: 'p-fin-2',
        personaName: 'Marcus · 宏观配置笔记',
        cohortName: '海外配置观察员',
        content:
          hour >= 12
            ? '外资盘更在意估值安全边际，在区域拆分出来前不会给太高盈利倍数扩张。'
            : '这组出货只是证实了市场此前已经消化掉的复苏预期。',
        isSynthetic: true,
      },
    ],
    executiveBrief:
      '基准趋势显示：资金面与基本面群体在 +6 小时冲高后快速分化，+24 小时至 +72 小时情绪稳定在微幅中性区间，成交量延续性成为核心锚点。',
  },
  {
    clusterId: 'cluster-defaults',
    agentCount: 36,
    estimatedTokens: 13800,
    variables: [
      {
        id: 'cluster-defaults-v1',
        label: '官方发布热修，首屏改为显式开关询问',
        isPreset: true,
        active: false,
        impactSummary: '开发者信任快速恢复，功能正向口碑重占主流',
      },
      {
        id: 'cluster-defaults-v2',
        label: '社区抓包传出未标注的私有仓库索引片段',
        isPreset: true,
        active: false,
        impactSummary: '企业安全团队集体警戒，触发回滚或替代潮',
      },
      {
        id: 'cluster-defaults-v3',
        label: '开放企业级策略锁与本地审计日志导出',
        isPreset: true,
        active: false,
        impactSummary: '工程团队合规顾虑消散，开始批准全量升级',
      },
    ],
    cohortDefs: [
      { name: '效率优先用户', baseShare: 25, baseSentiment: 0.31, narrativeEarly: '自动共享上下文确实大幅减少配置', narrativeLate: '只要能自己关掉就没大问题' },
      { name: '企业安全与合规团队', baseShare: 23, baseSentiment: -0.34, narrativeEarly: '没有策略锁前一律暂缓团队升级', narrativeLate: '要求审计日志落盘到内网 SIEM' },
      { name: '开源工具维护者', baseShare: 20, baseSentiment: -0.05, narrativeEarly: '关注许可证与默认遥测的透明边界', narrativeLate: '建议把默认值写成保守离线档' },
      { name: '海外研发团队负责人', baseShare: 18, baseSentiment: 0.08, narrativeEarly: '工具好不好用看能否安全规模化推给全员', narrativeLate: '在等显式 opt-out 官方补丁' },
      { name: '观望换代用户', baseShare: 14, baseSentiment: -0.04, narrativeEarly: '先停留在上个稳定版看社区反馈', narrativeLate: '热修落地后再评估是否迁移' },
    ],
    postsByHour: (hour) => [
      {
        id: `gov-${hour}-1`,
        personaId: 'p-gov-1',
        personaName: '陈默 · 研发安全负责人',
        cohortName: '企业安全与合规团队',
        content:
          hour >= 24
            ? '我们已经在内部包仓库冻结了这次版本，直到官方把组织级策略锁写入发行说明。'
            : '哪怕默认条款里写了脱敏，只要没提供显式关闭入口和本地审计清单，安全评审就过不去。',
        isSynthetic: true,
      },
      {
        id: `gov-${hour}-2`,
        personaId: 'p-gov-2',
        personaName: 'Devon · 全栈 Team Lead',
        cohortName: '海外研发团队负责人',
        content:
          hour >= 12
            ? '团队试用组反馈提效很高，现在只差一个明确的管理员强制关闭参数。'
            : '功能本身很实用，真希望能给一个一页说清默认行为的控制面板。',
        isSynthetic: true,
      },
    ],
    executiveBrief:
      '基准趋势显示：效率优先群体与企业安全团队呈现明显两极对冲，+24 小时起决定整体均值走向的关键不再是功能体验，而是默认控制权回应速度。',
  },
  {
    clusterId: 'cluster-creator-tools',
    agentCount: 32,
    estimatedTokens: 12400,
    variables: [
      {
        id: 'cluster-creator-tools-v1',
        label: '主流内容平台宣布辅助创作合规免标记白名单',
        isPreset: true,
        active: false,
        impactSummary: '商业接单疑虑解除，创作者采纳意愿大幅提升',
      },
      {
        id: 'cluster-creator-tools-v2',
        label: '平台削减快节奏流水线内容分成权重',
        isPreset: true,
        active: false,
        impactSummary: '效率红利焦虑上升，讨论转向差异化质感',
      },
      {
        id: 'cluster-creator-tools-v3',
        label: '开源社区放出主流非编软件一键无损导出桥接',
        isPreset: true,
        active: false,
        impactSummary: '专业剪辑管线快速接纳，工具实用度大幅增强',
      },
    ],
    cohortDefs: [
      { name: '腰部日更视频作者', baseShare: 27, baseSentiment: 0.44, narrativeEarly: '先把一天粗剪压缩到一小时', narrativeLate: '正用节省的时间补强选题深度' },
      { name: '商业广告制作团队', baseShare: 20, baseSentiment: 0.05, narrativeEarly: '紧盯甲方商用素材版权条款', narrativeLate: '无损工程导出落地才敢入正式管线' },
      { name: '平台规则观察者', baseShare: 18, baseSentiment: -0.08, narrativeEarly: '担心产能暴涨稀释平台流量池', narrativeLate: '追问激励分成与人工审核边界' },
      { name: '海外独立创作者', baseShare: 21, baseSentiment: 0.39, narrativeEarly: '积极共享端侧组合工作流预设', narrativeLate: '开始把工作流打包成模板发布' },
      { name: '传统精剪创作者', baseShare: 14, baseSentiment: -0.11, narrativeEarly: '认为粗剪可替代，精剪审美仍稀缺', narrativeLate: '观望实际观众留存与完播变化' },
    ],
    postsByHour: (hour) => [
      {
        id: `cre-${hour}-1`,
        personaId: 'p-cre-1',
        personaName: '小羽 · 独立科技博主',
        cohortName: '腰部日更视频作者',
        content:
          hour >= 24
            ? '连续三天全用本地插件跑粗剪和字幕校对，单期省出三小时去打磨实拍镜头，完播反而微涨。'
            : '刚把工程模板套进工作站里，导出速度比云端渲染稳定太多了。',
        isSynthetic: true,
      },
      {
        id: `cre-${hour}-2`,
        personaId: 'p-cre-2',
        personaName: 'Noah · Motion Designer',
        cohortName: '海外独立创作者',
        content:
          hour >= 12
            ? '大家讨论焦点已经从单个插件效果变成整个端侧预设流水线能不能分享给客户。'
            : '速度优势已经没争议了，下一周大家只会关心商用导出授权和细节可控度。',
        isSynthetic: true,
      },
    ],
    executiveBrief:
      '基准趋势显示：+0 小时至 +48 小时端侧效率正口碑持续外溢；+48 小时后商业制作团队的合规与分成诉求逐渐成为新的边际变量。',
  },
]

const HOURS = [0, 6, 12, 24, 48, 72]

export const swarms: SwarmSimulation[] = DOMAIN_SPECS.map((spec, sIdx) => ({
  id: `swarm-${spec.clusterId}`,
  clusterId: spec.clusterId,
  agentCount: spec.agentCount,
  maxHour: 72,
  estimatedTokens: spec.estimatedTokens,
  actualTokens: 0,
  status: 'ready',
  variables: spec.variables,
  activeVariableIds: [],
  timeline: HOURS.map((hour) => {
    const progress = hour / 72
    const cohorts = normalizeCohortShares(
      spec.cohortDefs.map((def, cIdx) => {
        const wave = Math.sin((hour + cIdx * 7 + sIdx * 5) / 14) * 3.1
        const sentWave = Math.sin((hour + cIdx * 5 + sIdx * 3) / 16) * 0.14
        return {
          id: `${spec.clusterId}-cohort-${cIdx}`,
          name: def.name,
          sharePercent: Math.max(5, def.baseShare + wave),
          avgSentiment: Math.max(-0.95, Math.min(0.95, def.baseSentiment + sentWave)),
          dominantNarrative: progress >= 0.35 ? def.narrativeLate : def.narrativeEarly,
          x: 15 + cIdx * 17,
          y: 25 + ((cIdx * 19 + hour) % 50),
        }
      }),
    )

    return {
      stepHour: hour,
      cohorts,
      syntheticPosts: spec.postsByHour(hour),
    }
  }),
  executiveBrief: spec.executiveBrief,
}))
