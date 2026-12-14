import type { DebateSession } from '@/contracts/glassnews'
import { isoOffset } from './clusters'

export const debates: DebateSession[] = [
  {
    id: 'debate-cluster-open-model',
    clusterId: 'cluster-open-model',
    modelUsed: '本地 · Qwen4',
    durationMs: 8400,
    createdAt: isoOffset(0.35),
    messages: [
      {
        id: 'open-m1',
        observerRole: 'insider',
        observerName: '一线视角',
        stanceTag: '架构收益',
        stanceSide: 'constructive',
        content:
          '从技术报告细节看，KV 压缩与稀疏注意力确实能把 128K 长上下文的显存峰值压低约三成，这对单卡工作站与边缘推理意义真实存在。',
        citedSourceIds: ['S1'],
        round: 1,
      },
      {
        id: 'open-m2',
        observerRole: 'public',
        observerName: '应用与用户',
        stanceTag: '门槛感知',
        stanceSide: 'neutral',
        content:
          '开发群和社区最买账的是“能用消费级显卡跑动长文档”，只要部署脚本能在一小时内跑通，传播势能就会继续放大。',
        citedSourceIds: ['S1', 'S3'],
        round: 1,
      },
      {
        id: 'open-m3',
        observerRole: 'skeptic',
        observerName: '风险审视',
        stanceTag: '口径漏洞',
        stanceSide: 'skeptic',
        replyToMessageId: 'open-m1',
        content:
          '问题在于报告表格默认 batch=1 且未公布连续批处理下的 TTFT 曲线。一旦线上并发上升，KV 压缩的额外调度开销很容易吞掉账面成本优势。',
        citedSourceIds: ['S2', 'S4'],
        round: 2,
      },
      {
        id: 'open-m4',
        observerRole: 'historian',
        observerName: '历史参照',
        stanceTag: '三段周期',
        stanceSide: 'neutral',
        replyToMessageId: 'open-m2',
        content:
          '过去两年多次“低成本开源模型”发布都走过相同剧本：首日降本海报刷屏、次日社区复现拆口径、第 72 小时才看清托管云厂商的实际定价。',
        citedSourceIds: ['S3', 'S4'],
        round: 2,
      },
      {
        id: 'open-m5',
        observerRole: 'viral_analyst',
        observerName: '传播观察',
        stanceTag: '温差结构',
        stanceSide: 'constructive',
        replyToMessageId: 'open-m3',
        content:
          '这次温差的本质是叙事单位错位：中文圈传播“降本突破”，英文工程圈追问“serving recipe”。只要 48h 内放出完整 vLLM 压测脚本，两侧会快速合流。',
        citedSourceIds: ['S1', 'S2', 'S3'],
        round: 2,
      },
    ],
    verdict: {
      consensus: [
        '长上下文显存占用确有工程改进，但尚未经过多并发生产流量压测。',
        '未来 72 小时独立第三方 vLLM/SGLang 复现比官方补充宣传更关键。',
      ],
      coreDivergences: [
        '单卡低并发的显存优势能否平滑迁移到高并发企业 API 经济账。',
        '低精度量化后复杂检索准确率是否存在未披露的尾部退化。',
      ],
      branches72h: [
        {
          title: '放出完整压测与量化脚本',
          probabilityRange: '45%–55%',
          triggerSignal: '官方仓库更新多并发基准与第三方服务商实测价格',
          outcomeSummary: '英文社区疑虑消散，讨论转向生态插件适配。',
        },
        {
          title: '仅追加单卡 Demo 视频',
          probabilityRange: '30%–40%',
          triggerSignal: '只展示单会话长文本效果而回避并发延迟指标',
          outcomeSummary: '中外温差扩大，技术派维持观望。',
        },
        {
          title: '第三方复现出现显著尾延迟',
          probabilityRange: '15%–25%',
          triggerSignal: 'HN 与知乎同步出现高压测回退报告',
          outcomeSummary: '“降本神话”转为口径争议反转。',
        },
      ],
    },
    suggestedCapsules: [
      {
        claim: '未来 72 小时内出现至少两份基于 vLLM 或 SGLang 的独立并发延迟复现报告。',
        dueAt: isoOffset(-72),
        checkCriteria: '核查 GitHub Issue、X 技术实测帖及知乎工程回答。',
      },
      {
        claim: '若官方补充全口径脚本，中外温差指数将在 48 小时内回落至 65 以下。',
        dueAt: isoOffset(-48),
        checkCriteria: '对比更新后两地社区代表帖的情绪均值。',
      },
    ],
  },
  {
    id: 'debate-cluster-supply-chain',
    clusterId: 'cluster-supply-chain',
    modelUsed: 'DeepSeek-V4 Pro',
    durationMs: 9600,
    createdAt: isoOffset(1.1),
    messages: [
      {
        id: 'fin-m1',
        observerRole: 'insider',
        observerName: '一线视角',
        stanceTag: '排产拐点',
        stanceSide: 'constructive',
        content:
          '从上游晶圆与模组排产看，本季度环比改善确实超出年初保守指引，重点客户正在为下季新品建立安全库存。',
        citedSourceIds: ['S5'],
        round: 1,
      },
      {
        id: 'fin-m2',
        observerRole: 'public',
        observerName: '应用与用户',
        stanceTag: '兑现担忧',
        stanceSide: 'neutral',
        content:
          '盘中冲高回落让大家有点犹豫：如果好消息早就体现在过去十个交易日涨幅里，现在追高是不是接了短线兑现盘？',
        citedSourceIds: ['S6'],
        round: 1,
      },
      {
        id: 'fin-m3',
        observerRole: 'skeptic',
        observerName: '风险审视',
        stanceTag: '区域缺口',
        stanceSide: 'skeptic',
        replyToMessageId: 'fin-m1',
        content:
          '本次公告最致命的留白是缺少北美与亚太渠道拆解。若增量主要来自提前备货避险，下月一旦消费端不动，二次去库压力会很快反噬。',
        citedSourceIds: ['S8'],
        round: 2,
      },
      {
        id: 'fin-m4',
        observerRole: 'historian',
        observerName: '历史参照',
        stanceTag: '估值锚定',
        stanceSide: 'neutral',
        replyToMessageId: 'fin-m2',
        content:
          '过去两轮电子库存周期里，“第一份排产回暖公告”通常对应高换手震荡而非单边主升，真正走强发生在分区域出货确认之后。',
        citedSourceIds: ['S7'],
        round: 2,
      },
      {
        id: 'fin-m5',
        observerRole: 'viral_analyst',
        observerName: '传播观察',
        stanceTag: '预期博弈',
        stanceSide: 'constructive',
        replyToMessageId: 'fin-m3',
        content:
          '中文快讯聚焦“环比回暖”，海外讨论聚焦“already priced in”。两股力量拉扯下，未来两天成交额能否守住放量均线将给出最直接定价投票。',
        citedSourceIds: ['S5', 'S7', 'S8'],
        round: 2,
      },
    ],
    verdict: {
      consensus: [
        '上游排产已脱离最悲观区间，补库动作真实发生。',
        '当前公告不足以单独证明终端消费进入全面扩张周期。',
      ],
      coreDivergences: [
        '近期股价上涨是否已充分定价本轮温和补库。',
        '拉货增量究竟源自终端回暖还是区域关税前置备货。',
      ],
      branches72h: [
        {
          title: '多家券商拆出亚太/北美分项维持高增',
          probabilityRange: '35%–45%',
          triggerSignal: '渠道纪要确认终端动销同步加速且库存天数下降',
          outcomeSummary: '市场从“利好出尽”转向盈利上修行情。',
        },
        {
          title: '板块缩量回到事件前箱体震荡',
          probabilityRange: '40%–50%',
          triggerSignal: '无更多细节补充，短线资金换手率回落',
          outcomeSummary: '验证“数据只是确认已知信息，而非新催化剂”。',
        },
        {
          title: '海外大行下调二季度补库持续性',
          probabilityRange: '15%–25%',
          triggerSignal: '买方报告指出区域渠道库存堆积超预期',
          outcomeSummary: '预期透支担忧占上风，触发估值回撤。',
        },
      ],
    },
    suggestedCapsules: [
      {
        claim: '未来 48 小时内该供应链板块价格维持震荡且成交量较公告日回落。',
        dueAt: isoOffset(-48),
        checkCriteria: '比对公告日与未来两个交易日板块成交额与收盘区间。',
      },
      {
        claim: '卖方补充纪要将在本周内明确披露分区域出货结构以回应 S8 质疑。',
        dueAt: isoOffset(-72),
        checkCriteria: '追踪公开研报与机构路演摘要中的区域拆解数据。',
      },
    ],
  },
  {
    id: 'debate-cluster-defaults',
    clusterId: 'cluster-defaults',
    modelUsed: 'GPT-6.2 Sol',
    durationMs: 7900,
    createdAt: isoOffset(2.1),
    messages: [
      {
        id: 'gov-m1',
        observerRole: 'insider',
        observerName: '一线视角',
        stanceTag: '默认体验',
        stanceSide: 'constructive',
        content:
          '从实测看，新功能默认拉通团队上下文的确能砍掉大量重复提示词配置，零配置上手是中小团队迅速体会到效率收益的关键。',
        citedSourceIds: ['S9'],
        round: 1,
      },
      {
        id: 'gov-m2',
        observerRole: 'public',
        observerName: '应用与用户',
        stanceTag: '透明控制',
        stanceSide: 'neutral',
        content:
          '大家并不反对工具更聪明，反感的是更新后不知不觉就默认开启了数据同步，找关闭按钮要翻好几层设置菜单。',
        citedSourceIds: ['S11', 'S12'],
        round: 1,
      },
      {
        id: 'gov-m3',
        observerRole: 'skeptic',
        observerName: '风险审视',
        stanceTag: '审计盲区',
        stanceSide: 'skeptic',
        replyToMessageId: 'gov-m1',
        content:
          '“默认全开”碰触了企业研发内控红线。没有管理员策略锁与完整可导出的审计日志，安全团队只能直接封禁整个版本升级。',
        citedSourceIds: ['S10', 'S11'],
        round: 2,
      },
      {
        id: 'gov-m4',
        observerRole: 'historian',
        observerName: '历史参照',
        stanceTag: '先例镜像',
        stanceSide: 'neutral',
        replyToMessageId: 'gov-m3',
        content:
          'IDE 与 SaaS 工具历史上凡是动到默认遥测或上下文上传的，几乎都不得不在一周内靠补丁“首屏二选一确认”来挽回核心开发者口碑。',
        citedSourceIds: ['S10', 'S12'],
        round: 2,
      },
      {
        id: 'gov-m5',
        observerRole: 'viral_analyst',
        observerName: '传播观察',
        stanceTag: '冲突焦点',
        stanceSide: 'constructive',
        replyToMessageId: 'gov-m2',
        content:
          '目前两边社区都不否定产品本身，争议高度集中于“默认开关设计”。一旦团队发出小版本把控制权提到首次弹窗，负评会迅速归零。',
        citedSourceIds: ['S9', 'S11', 'S12'],
        round: 2,
      },
    ],
    verdict: {
      consensus: [
        '功能本身的效率增益获得跨平台普遍认可。',
        '舆论反弹指向“静默默认开启”，而非技术路径失败。',
      ],
      coreDivergences: [
        '新用户零门槛开箱体验与企业安全默认最小权限之间的权重取舍。',
        '文档声明免责能否替代可机器校验的策略锁（policy lock）。',
      ],
      branches72h: [
        {
          title: '发布热修将开关前置为显式询问',
          probabilityRange: '55%–65%',
          triggerSignal: '官方更新公告增加默认 opt-in 选择器与审计导出说明',
          outcomeSummary: '核心开发者口碑回暖，企业审批放行。',
        },
        {
          title: '仅补充 FAQ 文档不做界面改动',
          probabilityRange: '25%–35%',
          triggerSignal: '官方强调数据脱敏但保持默认开启策略不变',
          outcomeSummary: '大厂合规封禁名单扩散，社区持续科普绕过脚本。',
        },
        {
          title: '爆出具体未授权上下文外传案例',
          probabilityRange: '10%–15%',
          triggerSignal: '独立抓包复现发现闭源仓库片段外流',
          outcomeSummary: '争议升级为公共信任危机。',
        },
      ],
    },
    suggestedCapsules: [
      {
        claim: '官方团队将在 72 小时内发布变更说明或热修版本，显式提供默认关闭或首屏选择器。',
        dueAt: isoOffset(-72),
        checkCriteria: '观察官方 Changelog、Release Notes 与公告回应。',
      },
      {
        claim: '后续一周社区讨论中“默认设置与审计日志”引用率仍高于纯功能演示帖。',
        dueAt: isoOffset(-96),
        checkCriteria: '统计知乎、Reddit 与 X 的高频讨论子主题分布。',
      },
    ],
  },
  {
    id: 'debate-cluster-creator-tools',
    clusterId: 'cluster-creator-tools',
    modelUsed: '本地 · Qwen4',
    durationMs: 7400,
    createdAt: isoOffset(2.9),
    messages: [
      {
        id: 'cre-m1',
        observerRole: 'insider',
        observerName: '一线视角',
        stanceTag: '产线实效',
        stanceSide: 'constructive',
        content:
          '本地端侧插件直接吃进时间线工程文件，省去了频繁上传下载大视频的等待，把原本一天的粗剪节奏压进一小时，这是实打实的生产力台阶。',
        citedSourceIds: ['S13', 'S16'],
        round: 1,
      },
      {
        id: 'cre-m2',
        observerRole: 'public',
        observerName: '应用与用户',
        stanceTag: '成本顾虑',
        stanceSide: 'neutral',
        content:
          '工作效率是翻倍了，但全网日更密度上去以后，单个视频的推荐分成会不会被稀释？硬件升级和授权费还得自己掏腰包。',
        citedSourceIds: ['S14'],
        round: 1,
      },
      {
        id: 'cre-m3',
        observerRole: 'skeptic',
        observerName: '风险审视',
        stanceTag: '授权空白',
        stanceSide: 'skeptic',
        replyToMessageId: 'cre-m1',
        content:
          '现在大家晒出来的都是无商业约束的个人演示；一旦接商业广告商单，底层预训练素材追溯与平台强加水印归属条款还没对齐，容易卡在法务验收。',
        citedSourceIds: ['S14', 'S15'],
        round: 2,
      },
      {
        id: 'cre-m4',
        observerRole: 'historian',
        observerName: '历史参照',
        stanceTag: '工具普及律',
        stanceSide: 'neutral',
        replyToMessageId: 'cre-m2',
        content:
          '从非编软件普及到 LUT 预设市场，每次创作效率跃迁都会经历“先比拼上手教程、再倒逼平台修订分成与版权白名单”的两步演进。',
        citedSourceIds: ['S13', 'S16'],
        round: 2,
      },
      {
        id: 'cre-m5',
        observerRole: 'viral_analyst',
        observerName: '传播观察',
        stanceTag: '双圈温差',
        stanceSide: 'constructive',
        replyToMessageId: 'cre-m3',
        content:
          '英文圈更早把工程预设与无损导出拆成教程包共享，中文圈则更快直奔商业变现与账号矩阵效率，两边其实正好互补短板。',
        citedSourceIds: ['S13', 'S15', 'S16'],
        round: 2,
      },
    ],
    verdict: {
      consensus: [
        '本地化、无损介入现有剪辑管线带来的效率红利已成明确事实。',
        '生态长跑瓶颈不在模型生成速度，而在商用授权与平台分成匹配度。',
      ],
      coreDivergences: [
        '产能提升会扩大头部创作者变现优势，还是加剧腰部同质化内卷。',
        '平台级水印与版权溯源规则是否会在季度内强制落地。',
      ],
      branches72h: [
        {
          title: '开源工程模板与预设包井喷',
          probabilityRange: '50%–60%',
          triggerSignal: 'B站与 X 同步涌现可一键导入的标准管线工程文件',
          outcomeSummary: '工具向中小创作者常规工作台稳步渗透。',
        },
        {
          title: '平台发布新规明确辅助创作标示与激励口径',
          probabilityRange: '25%–35%',
          triggerSignal: '主流内容平台更新商用声明与分成细则',
          outcomeSummary: '商业观望情绪消退，商单采纳加速。',
        },
        {
          title: '商用素材版权争议打断扩散节奏',
          probabilityRange: '15%–20%',
          triggerSignal: '出现代表性商单下架或版权方联合函件',
          outcomeSummary: '商用工作流暂时退回纯个人实验场景。',
        },
      ],
    },
    suggestedCapsules: [
      {
        claim: '未来 72 小时内以本地工作流预设教程为主的正向案例增速仍高于版权争议讨论。',
        dueAt: isoOffset(-72),
        checkCriteria: '比对 B站实测教程与微博规则争论的互动量变化。',
      },
      {
        claim: '主要工具社区将在一周内释出面向商用剪辑管线的非破坏性导出规范插件。',
        dueAt: isoOffset(-120),
        checkCriteria: '追踪 HN 与创作者开源仓库新发布的集成插件列表。',
      },
    ],
  },
]
