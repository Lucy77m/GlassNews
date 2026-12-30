import { ALL_ADAPTER_CATALOG } from '../../src/contracts/adapter-catalog'
import { DEFAULT_CN_RSS_PRESETS } from '../../src/contracts/rss-catalog'
import type { R39Category, R39Channel, R39Topic } from '../../e2e/helpers/r39-dense-data'

/**
 * README 截图用的演示数据。地点、机构、人物、数字和仓库全部虚构，不是真实报道。
 * 来源名称只用来展示应用里的真实信源字标。
 */
const ORIGIN = 'https://glassnews-demo.test'
export const demoTopicId = (index: number) => 'r39-topic-' + String(index).padStart(3, '0')

const channel = (id: string): R39Channel => {
  const adapter = ALL_ADAPTER_CATALOG.find((item) => item.id === id)
  if (adapter) return { board: id, platform: id, label: adapter.label, global: adapter.networkTier === 'global' }
  const feed = DEFAULT_CN_RSS_PRESETS.find((item) => item.label === id && item.enabled)
  if (!feed) throw Error('Unknown demo channel ' + id)
  return { board: 'rss:' + feed.url, platform: 'rss', label: feed.label, feedUrl: feed.url }
}

const POOLS: Record<R39Category, string[]> = {
  ai: ['qbitai', 'aibase', 'ithome', 'zhihu', 'kr36', 'InfoQ 中文', '爱范儿'],
  tech: ['ithome', 'sspai', 'kr36', 'juejin', '爱范儿', 'zhihu', 'InfoQ 中文'],
  finance: ['cls', 'wallstreetcn', 'jin10', 'kr36', 'qqnews'],
  society: ['thepaper', 'weibo', 'baidu', 'qqnews', 'toutiao', 'ifeng', 'netease'],
  hot: ['weibo', 'thepaper', 'douyin', 'zhihu', 'toutiao', 'baidu', 'bilibili'],
  culture: ['bilibili', 'thepaper', 'netease', 'weibo', '游研社', 'zhihu', '机核 GCORES'],
  sports: ['dongqiudi', 'hupu', '中新网体育', 'weibo'],
}

type Seed = [category: R39Category, headline: string, short: string, summary: string, sources: number]
/** 每家一条：来源、标题、摘要。用于展示同一件事的不同说法。 */
type Told = [source: string, title: string, excerpt: string]

const LEAD: Told[] = [
  ['thepaper', '云汀新区12座图书馆试行通宵开放，首周夜间到馆3.6万人次', '云汀新区文旅部门介绍，12座公共图书馆自12月22日起试行24小时开放，首周22时至次日6时到馆3.6万人次。试行期为三个月，结束后公布评估结果。'],
  ['weibo', '云汀图书馆通宵开放', '有网友晒出凌晨两点的阅览室，座位几乎坐满。话题下讨论最多的是末班车、值班人员休息和夜间饮水。'],
  ['qqnews', '云汀新区公共图书馆试行夜间开放，增开3条夜班接驳线', '交通部门同步增开3条夜班接驳线，每40分钟一班，串联其中9座图书馆和两处换乘站。'],
  ['zhihu', '如何看待云汀新区图书馆试行通宵开放？', '一位在馆值夜班的回答者说，凌晨人最多的不是学生，而是等早班车的人和刚下夜班的人。'],
  ['toutiao', '通宵图书馆首周3.6万人次，值班人员实行三班轮换', '馆方称夜间每馆安排4名工作人员和1名安保，采用三班轮换，并向社会招募周末志愿者。'],
  ['ifeng', '一座城市为什么需要不关灯的图书馆', '记者在两座图书馆各待了一夜，记录了23位读者的去向。有人备考，有人写方案，也有人只是想找个安静的地方坐一会儿。'],
  ['bilibili', '在通宵图书馆待到天亮是什么体验', '从晚上十点到早上六点，用一条视频看完闭馆铃声不再响起的一夜。'],
]
const VOICE: Told[] = [
  ['qbitai', '澄心实验室开源语音模型“回声2”，手机上就能离线转写', '模型提供0.9B与3B两个版本，小版本可在手机上离线运行。团队公开了权重、评测脚本和训练数据说明。'],
  ['aibase', '回声2开源：支持19种方言，附带完整评测脚本', '官方评测显示，嘈杂环境下的字错率比上一代下降约三成，方言之间差距仍然明显。'],
  ['hn', 'Echo-2: an open speech model that runs offline on a phone', 'The release includes weights, evaluation scripts and a data statement. Commenters are asking about dialect coverage and licensing.'],
  ['zhihu', '如何评价澄心实验室开源的语音模型回声2？', '有开发者在旧手机上实测，十分钟录音转写约需两分钟，专有名词仍需要手动校对。'],
  ['ithome', '澄心实验室发布回声2语音模型，最低4GB内存可运行', '安装包约780MB，首批提供安卓与桌面示例应用，iOS示例预计下月放出。'],
]
const CAR: Told[] = [
  ['cls', '拾光汽车：换电网络明年扩至600座，前三季度研发投入增长18%', '公司在投资者交流会上表示，新增站点以县城和高速服务区为主，单站建设成本较去年下降。'],
  ['wallstreetcn', '拾光汽车把换电站开进县城，回本周期仍是最大疑问', '分析认为，县城站点的使用频率决定回本时间，公司尚未披露单站日均换电次数。'],
  ['kr36', '拾光汽车计划新增240座换电站，县城占六成', '按现有360座计算，明年底总数将达到600座。首批县城站点会与停车场运营方合作。'],
  ['ithome', '拾光汽车披露换电扩张计划', '公告未给出具体投资金额，称将根据实际使用情况分批建设。'],
]
const TOLD: Record<number, Told[]> = { 0: LEAD, 1: VOICE, 2: CAR }

const SEEDS: Seed[] = [
  ['society', LEAD[0][1], '云汀图书馆通宵开放', LEAD[0][2], 7],
  ['ai', VOICE[0][1], '回声2语音模型开源', VOICE[0][2], 5],
  ['finance', CAR[0][1], '拾光汽车扩建换电站', CAR[0][2], 4],
  ['hot', '北岭港迎来今冬第一场雪，轮渡增开早晚两班', '北岭港初雪', '港口气象站上午8时测得积雪4厘米。轮渡公司增开两班，并提醒旅客留出换乘时间。', 5],
  ['tech', '墨羽科技公布折叠屏维修价目表，内屏更换降至899元', '折叠屏维修降价', '新价目表覆盖近四年机型，用户可以自备第三方检测报告，维修后旧屏可选择带走。', 4],
  ['culture', '海棠影社修复1957年胶片长片《渡口》，将在10城重映', '老片《渡口》修复重映', '修复用时14个月，补回了缺失的两分钟对白。部分场次安排修复师现场讲解。', 4],
  ['sports', '青澜海燕加时逆转北岭雪豹，时隔六年重返决赛', '青澜海燕重返决赛', '末节落后11分的青澜海燕靠连续三记三分追平，加时赛以98比94取胜。', 4],
  ['society', '临溪市为老旧小区加装电梯，首批216部明年开工', '临溪老楼加装电梯', '低层住户的补偿方案同时公布，施工期间每个单元都会设置临时坡道。', 4],
  ['ai', '鹿溪医药公开AI读片复核流程：医生签字前不出报告', 'AI读片必须医生签字', '医院方面称，系统只标注可疑区域，最终结论由两名医生分别给出。', 3],
  ['finance', '青穗银行上线县域小店贷，单户最高30万元', '县域小店贷上线', '贷款按月付息，可随时提前还款，首批覆盖46个县。', 3],
  ['tech', '开源笔记软件“纸鸢”发布3.0，支持纯文本双向同步', '纸鸢笔记3.0发布', '新版把同步协议单独开源，用户可以自建服务器，旧版笔记无需转换。', 3],
  ['hot', '望舒城末班地铁延长至零点四十，跨年夜通宵运营', '望舒地铁跨年通宵', '跨年夜全线网不停运，三座换乘站设置单向客流，建议提前查看出口。', 5],
  ['society', '白榆镇小学把操场借给夜校，学费一学期60元', '60元的夜校', '开设烘焙、摄影和修自行车等11门课，报名两小时内全部约满。', 3],
  ['finance', '澜芯半导体成熟制程产线满负荷，交货周期缩至9周', '澜芯交货周期缩短', '公司称汽车与家电订单占比过半，明年一季度仍以稳定交付为先。', 3],
  ['ai', '飞梭机器人让仓库机械臂先学“慢下来”，破损率降了一半', '机械臂学会慢下来', '研究团队公布了抓取易碎品的数据集，包含6.2万次失败记录。', 3],
  ['culture', '独立游戏《灯塔来信》上线首日好评率96%，由三人小组完成', '灯塔来信上线', '游戏流程约五小时，全部信件文本可在通关后导出阅读。', 3],
  ['sports', '临溪木兰官宣21岁门将续约三年', '临溪木兰门将续约', '本赛季她出场17次，9场零封，扑出两粒点球。', 2],
  ['tech', '浏览器“浮舟”测试无弹窗下载，默认拦截静默安装', '浮舟浏览器拦截静默安装', '被拦截的安装包会显示来源和签名状态，由用户决定是否继续。', 2],
  ['hot', '石岐县一家面馆把菜单印成盲文，熟客自发来当志愿者', '印着盲文的菜单', '店主说最初只是为了方便一位老顾客，后来附近十几家店也来借模板。', 4],
  ['society', '沧原省发布冬季用气调度方案，优先保障居民取暖', '沧原冬季保供', '方案按气温划分三档响应，工业用户错峰时段提前48小时通知。', 3],
  ['ai', '一份给老师的AI备课指南：哪些环节别交给模型', 'AI备课指南', '指南由32位一线教师合写，列出适合与不适合使用模型的教学环节。', 2],
  ['finance', '归鸿物流试点夜间高铁快件，跨省次晨达覆盖18城', '夜间高铁快件', '试点使用末班列车的闲置车厢，首批只接受文件与药品。', 3],
  ['tech', '社区维护者访谈：怎样把一个老项目平稳交出去', '老项目如何交接', '受访者建议先补齐测试和发布文档，再谈权限移交。', 2],
  ['culture', '南浦湾旧船厂改成纸艺馆，开馆展免费到二月', '船厂变纸艺馆', '展厅保留了原来的龙门吊，观众可以在船坞里试做一张纸。', 2],
  ['hot', '赤松岛渔民救起受伤海龟，康复后带着定位器回家', '海龟带着定位器回家', '救助站将公开海龟的游动路线，数据每六小时更新一次。', 4],
  ['society', '青澜市公开全部公交到站数据，开发者可免费调用', '青澜公交数据开放', '接口包含实时位置和拥挤程度，历史数据每月打包发布。', 3],
  ['ai', '小模型也能做长文摘要？澄心实验室给出一组对照实验', '小模型长文摘要', '结论是分段后再合并的办法更稳，但会漏掉跨段落的因果关系。', 2],
  ['sports', '云汀飞鱼包揽接力前两名，队史首次', '云汀飞鱼接力包揽', '两支队伍相差0.14秒，最后一棒都由19岁小将完成。', 2],
  ['finance', '东岸粮油期货午后回落，机构称现货供应充足', '粮油期货回落', '仓单数量连续三周增加，贸易商以按需补货为主。', 2],
  ['tech', '拆解一台十年前的路由器：为什么它还能跑', '十年路由器拆解', '作者更换了两颗电容，并给出了刷入新系统的完整记录。', 2],
  ['culture', '一群听障演员排了一部“看得见”的话剧', '看得见的话剧', '全剧用手语和灯光推进剧情，字幕同步投在布景上。', 2],
  ['society', '医院走廊多了一台“慢速电梯”，专为轮椅和病床留时间', '慢速电梯', '电梯开门时间延长到12秒，早高峰由志愿者引导分流。', 2],
  ['hot', '大学生把错题本做成地铁线路图，网友：终于不迷路了', '错题本地铁图', '每条线代表一个知识点，换乘站是最容易混淆的概念。', 3],
  ['ai', '本地大模型省电指南：同样的问题少用四成电', '本地模型省电', '测试覆盖三台笔记本，降低上下文长度带来的收益最明显。', 2],
  ['tech', '键盘厂商公布全部键帽图纸，允许个人打印', '键帽图纸公开', '图纸采用开放许可，商用需要单独联系。', 2],
  ['finance', '小城酒店开始卖“半天房”，入住率回升到七成', '半天房', '经营者称，等车和午休的客人占了一半以上。', 2],
  ['sports', '业余跑团给盲人跑者做了一份配速语音包', '盲人跑者语音包', '语音包可离线使用，已有40多个跑团申请。', 2],
  ['society', '北岭港把防汛沙袋换成可折叠挡板，一人十分钟装完', '折叠防汛挡板', '首批500套优先发往低洼社区，汛期前完成演练。', 2],
  ['culture', '重读一本绝版菜谱：食材变了，火候没变', '重读绝版菜谱', '作者按原书做了30道菜，把“少许”换算成了克数。', 1],
  ['ai', '给模型出题的人：他们怎样判断一道题是好题', '给模型出题的人', '好题要有唯一答案，也要让人看懂为什么错。', 1],
  ['tech', '一次凌晨故障的完整复盘：告警没坏，是没人看得懂', '凌晨故障复盘', '团队把217条告警合并成19条，并写清每条的处理人。', 2],
  ['finance', '零售观察：社区店重新开始雇“记得住人名的店长”', '记得住人名的店长', '受访的六家门店里，有四家把熟客复购列入店长考核。', 1],
  ['hot', '一只橘猫误入考场，监考老师把它登记成“旁听生”', '旁听生橘猫', '考试照常进行，猫在最后一排睡了两个小时。', 3],
  ['society', '乡村邮递员退休前，给每户写了一封信', '邮递员的最后一封信', '他在同一条路线上走了31年，共写了186封。', 2],
]
const ENGLISH: Seed = ['tech', 'The library catalog that stayed readable for thirty years', '一份可读三十年的馆藏目录',
  'A small harbor town kept its catalog in plain text files. Three decades later, every record still opens.', 1]
export const DEMO_ENGLISH_INDEX = 12

export function readmeDemoTopics(now: number): R39Topic[] {
  const seeds = [...SEEDS.slice(0, DEMO_ENGLISH_INDEX), ENGLISH, ...SEEDS.slice(DEMO_ENGLISH_INDEX)]
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const ranks = new Map<string, number>()
  const cursor = new Map<R39Category, number>()
  return seeds.map(([category, headline, short, summary, listed], index): R39Topic => {
    // AI 与财经的默认信源较少，多给一两家，报摊上每张卡才有足够条目。
    const count = category === 'ai' || category === 'finance' ? Math.max(listed, 4) : listed
    const id = demoTopicId(index)
    const pool = POOLS[category]
    const start = cursor.get(category) ?? 0
    cursor.set(category, start + count)
    const told: Told[] = TOLD[index] ?? (index === DEMO_ENGLISH_INDEX ? [['hn', headline, summary]]
      : Array.from({ length: count }, (_, order): Told => {
        const source = pool[(start + order) % pool.length]
        if (source === 'zhihu') return [source, `如何看待“${short}”？`, summary]
        if (['weibo', 'douyin', 'baidu'].includes(source)) return [source, short, summary]
        return [source, headline, summary]
      }))
    const fresh = index % 5 === 1
    const first = fresh ? 24 + index : 95 + (index * 47) % 520
    const sources = told.map(([source, title, excerpt], order) => {
      const from = channel(source)
      const rank = (ranks.get(from.board) ?? 0) + 1
      ranks.set(from.board, rank)
      const seen = Math.max(3, first - [0, 7, 19, 26, 41, 58, 73][order])
      return {
        id: `${id}-s${order}`, topicId: id, url: `${ORIGIN}/${id}/${order}`, channel: from, title, excerpt, rank,
        rankDelta: !fresh && (index + order) % 4 === 0 ? 2 + (index + order) % 7 : 0, runs: fresh ? 1 : 3 + index % 6,
        firstSeen: ago(seen), published: ago(seen + 4 + order), sentiment: (['positive', 'neutral', 'neutral'] as const)[(index + order) % 3],
      }
    })
    return {
      id, headline, summary, category, heat: Math.max(18, 98 - Math.round(index * 1.7)), updated: ago(3 + index),
      sparkline: Array.from({ length: 12 }, (_, hour) => Math.round(14 + hour * (2 + index % 4) + 9 * Math.sin((hour + index) * 1.3))),
      gap: index === 1 ? 26 : 0, sources,
    }
  })
}

export const DEMO_ZH_ARTICLE = [
  '晚上十点，云汀新区中心图书馆的闭馆铃没有响。值班馆员把大厅的灯调暗了一档，二楼阅览区仍有七十多个人。',
  '从12月22日开始，全区12座公共图书馆试行通宵开放，为期三个月。文旅部门公布的数据显示，首周夜间到馆3.6万人次，平均每馆每晚约430人。',
  '人们来这里的理由并不相同。靠窗的长桌坐着备考的学生，角落里有人在改第二天要交的方案。凌晨两点以后，刚下夜班的护士和等早班车的司机陆续进来，有人看书，也有人趴着睡一会儿。',
  '“我们原来担心没人来，现在担心座位不够。”馆员说。每馆夜间安排4名工作人员和1名安保，实行三班轮换，周末另有志愿者协助整理书架。',
  '交通是读者提得最多的问题。区交通部门同步增开3条夜班接驳线，每40分钟一班，经过其中9座图书馆。另外3座位于老城区，附近暂时没有夜班车。',
  '成本尚未公布。文旅部门表示，电费、人员和安保支出会在试行结束后一并公开，再决定保留全部场馆，还是只保留使用率较高的几座。',
]
export const DEMO_EN_ARTICLE: Array<[string, string]> = [
  ['When the harbor library bought its first computer, the head librarian asked for one thing: a catalog that could still be opened after the machine was gone.',
    '港口图书馆买下第一台电脑时，馆长只提了一个要求：机器报废以后，目录还要能打开。'],
  ['The staff chose plain text. Each book became one short file with a title, an author, a shelf mark and a note about its condition. No database license was needed, and anyone could read a record without special software.',
    '工作人员选了纯文本。每本书对应一个小文件，写着书名、作者、架位和品相。它不需要数据库授权，也不需要专门软件，谁都能读懂。'],
  ['Thirty years and five computers later, all 41,000 records still open. The library has changed its search tool four times, but it has never had to convert the catalog itself.',
    '三十年过去，电脑换了五台，4.1万条记录仍然全部能打开。检索工具换过四次，目录本身却从未转换过格式。'],
  ['The approach has limits. Editing the same record from two desks used to cause conflicts, and early files mixed several date formats. The team now checks every change overnight and keeps a full copy in the town hall.',
    '这种做法也有局限。两张桌子同时改一条记录会冲突，早期文件还混用了几种日期写法。如今团队每晚核对一次改动，并在镇政府存一份完整副本。'],
]
export const DEMO_EN_TITLE = '一份保持可读三十年的图书馆目录'

const repo = (name: string, description: string, language: string, stars: number, gain: number) =>
  ({ name, description, language, stars, gain, forks: Math.round(stars / 14), license: 'MIT' })
export const DEMO_REPOS = [
  repo('glassnews-demo/paper-kite', '把笔记存成普通文本文件，支持双向链接、全文搜索和自建同步。', 'TypeScript', 18_420, 1_286),
  repo('glassnews-demo/harbor-agent', 'Run long agent workflows on your own machine, with step replay, budget limits and a readable trace.', 'Python', 12_960, 1_104),
  repo('glassnews-demo/quiet-queue', 'A small job queue for single-server apps. One binary, one file, no broker to maintain.', 'Go', 9_375, 842),
  repo('glassnews-demo/lantern-ui', 'Accessible interface components with calm defaults and no runtime styling.', 'TypeScript', 7_810, 655),
  repo('glassnews-demo/tide-table', '在终端里浏览、筛选和比较大型 CSV，百万行也能秒开。', 'Rust', 6_248, 590),
  repo('glassnews-demo/echo-mobile', '语音模型回声2的安卓离线示例，包含录音、转写和校对界面。', 'Kotlin', 4_903, 517),
  repo('glassnews-demo/feed-lantern', 'Turn any reading list into a clean RSS feed you can host anywhere.', 'Python', 3_466, 302),
  repo('glassnews-demo/ink-diff', '按句子比较两份文稿，适合校对译文和修订合同。', 'Rust', 2_718, 244),
]
export const DEMO_README = [
  { type: 'paragraph', text: 'Paper Kite 是一款把笔记存成普通文本文件的开源工具。卸载以后，你的笔记仍然能用任何编辑器打开。' },
  { type: 'heading', level: 2, text: '为什么再做一个笔记软件' },
  { type: 'paragraph', text: '许多笔记工具把内容放进自己的数据库，换软件时要先导出再修复格式。Paper Kite 直接读写你选的文件夹，不另存一份。' },
  { type: 'heading', level: 2, text: '3.0 的主要变化' },
  { type: 'paragraph', text: '同步协议单独开源，可以部署在自己的服务器上。两台设备改了同一段文字时，会把两个版本并排显示，由你决定保留哪一个。' },
  { type: 'paragraph', text: '全文搜索改为增量索引。在一万篇笔记的测试库里，保存后不到一秒就能搜到新内容。' },
  { type: 'heading', level: 2, text: '快速开始' },
  { type: 'paragraph', text: '下载对应系统的安装包，选一个文件夹就能开始写。已有的 Markdown 笔记不需要转换。' },
]
