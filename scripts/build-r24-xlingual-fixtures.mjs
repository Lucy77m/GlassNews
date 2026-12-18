#!/usr/bin/env node
/**
 * R24 跨语同题聚合 · 人工标注 → fixtures 构建脚本（开发期一次性）。
 *
 * 输入：artifacts/r24/xlingual-raw/items.json（collect-r24-xlingual.mjs 采集的真实公开报道池）
 * 标注：本文件内 SAME_EVENT_CLUSTERS / DIFFERENT_EVENT_PAIRS（逐对人工审阅真实标题/导语后标注，
 *       每对附标注依据 rationale；严禁合成样本、严禁从冻结 600 对集拷贝）。
 * 输出：tests/fixtures/r24-xlingual/{items,pairs,manifest}.json + SHA256SUMS
 *
 * 切分：dev 70% / holdout 30%；same 事件簇整体进同一 split（防事件级泄漏），
 *       按事件名 SHA-256 稳定哈希决定；diff 对按对 ID 稳定哈希。
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RAW = 'artifacts/r24/xlingual-raw/items.json'
const OUT = process.argv.includes('--check') ? 'artifacts/r24/fixture-check' : 'tests/fixtures/r24-xlingual'

/** ── same_event 事件簇（每簇 = 同一具体新闻事件的中英文报道，簇内全部跨语对为正例） ── */
const SAME_EVENT_CLUSTERS = [
  { event: 'ev-chatgpt-dots-watch', rationale: "同一发布事件：ChatGPT 智能体 Dots 登陆 Apple Watch", pairs: [
    ['r24x-0517', 'r24x-0527'], ['r24x-0517', 'r24x-0534'],
    ['r24x-0517', 'r24x-0535'], ['r24x-0517', 'r24x-0315'],
  ] },
  { event: 'ev-amd-22core', rationale: "同一爆料事件：AMD 22 核 Zen 6 APU 现身 Geekbench 跑分库", pairs: [
    ['r24x-0581', 'r24x-0242'],
  ] },
  { event: 'ev-grok-lawsuit', rationale: "同一诉讼事件：Grok 赌博建议致男子自杀，马斯克与 SpaceX 被起诉", pairs: [
    ['r24x-0470', 'r24x-0487'], ['r24x-0469', 'r24x-0487'],
    ['r24x-0119', 'r24x-0487'],
  ] },
  { event: 'ev-waystone', rationale: "同一技术提案：比特币开发者提出 Waystone 抗量子计算方案", pairs: [
    ['r24x-0707', 'r24x-0720'],
  ] },
  { event: 'ev-bbc-licence', rationale: "同一政策事件：BBC 每户每年 150 英镑新收费方案", pairs: [
    ['r24x-0053', 'r24x-0167'],
  ] },
  { event: 'ev-m365-recovery', rationale: "同一服务事件：Microsoft 365 大面积故障后的恢复确认", pairs: [
    ['r24x-0396', 'r24x-0406'], ['r24x-0396', 'r24x-0416'],
  ] },
  { event: 'ev-muse-realtime-voice', rationale: "同一发布事件：Meta 推出 Muse Realtime Voice 实时语音模型", pairs: [
    ['r24x-0421', 'r24x-0431'],
  ] },
  { event: 'ev-openai-device-delay', rationale: "同一报道事件：OpenAI 首款 AI 硬件推迟、转向企业级应用", pairs: [
    ['r24x-0276', 'r24x-0291'], ['r24x-0280', 'r24x-0291'],
  ] },
  { event: 'ev-oracle-openai-pipeline', rationale: "同一审批事件：Oracle-OpenAI 新墨西哥数据中心天然气管道获批", pairs: [
    ['r24x-0281', 'r24x-0297'], ['r24x-0282', 'r24x-0297'],
  ] },
  { event: 'ev-tesla-eu-fsd', rationale: "同一监管事件：特斯拉辅助驾驶系统获欧盟全境批准", pairs: [
    ['r24x-0844', 'r24x-0337'], ['r24x-0845', 'r24x-0337'],
  ] },
  { event: 'ev-nyt-cannon-fodder', rationale: "同一报道事件：纽约时报关于中国 AI 企业被断供英伟达芯片的报道（炮灰）", pairs: [
    ['r24x-0352', 'r24x-0368'],
  ] },
  { event: 'ev-huang-congress', rationale: "同一听证事件：黄仁勋向美国国会承认与更多外籍人士有不当关系", pairs: [
    ['r24x-0031', 'r24x-0165'], ['r24x-0354', 'r24x-0165'],
  ] },
  { event: 'ev-spacex-broadcom-deny', rationale: "同一回应事件：马斯克否认 SpaceX 与博通合作研发自有芯片", pairs: [
    ['r24x-0468', 'r24x-0478'], ['r24x-0468', 'r24x-0479'],
    ['r24x-0468', 'r24x-0488'], ['r24x-0473', 'r24x-0478'],
    ['r24x-0473', 'r24x-0479'], ['r24x-0473', 'r24x-0488'],
  ] },
  { event: 'ev-spacex-trump-accounts', rationale: "同一计划事件：SpaceX 股票进入特朗普儿童账户（Trump Accounts）", pairs: [
    ['r24x-0467', 'r24x-0480'], ['r24x-0467', 'r24x-0481'],
    ['r24x-0467', 'r24x-0482'],
  ] },
  { event: 'ev-roman-images', rationale: "同一发布事件：NASA 罗曼太空望远镜首批图像曝光", pairs: [
    ['r24x-0489', 'r24x-0510'],
  ] },
  { event: 'ev-samsung-133b', rationale: "同一投资事件：三星将对美芯片制造投资提升至 1330 亿美元", pairs: [
    ['r24x-0564', 'r24x-0571'], ['r24x-0565', 'r24x-0571'],
  ] },
  { event: 'ev-samsung-15pct', rationale: "同一争议事件：美国被曝索要三星 15% 股权、Lutnick 否认施压", pairs: [
    ['r24x-0557', 'r24x-0596'],
  ] },
  { event: 'ev-hammack-hikes', rationale: "同一讲话事件：美联储 Hammack 称 2027 年还需数次加息", pairs: [
    ['r24x-0635', 'r24x-0643'],
  ] },
  { event: 'ev-btc-45k', rationale: "同一行情事件：比特币跌破/挣扎于 45,000 美元、极度看跌指标", pairs: [
    ['r24x-0708', 'r24x-0714'],
  ] },
  { event: 'ev-un-chief-11th', rationale: "同一僵局事件：联合国秘书长遴选第 11 轮投票无果、或推举临时领导人", pairs: [
    ['r24x-0747', 'r24x-0756'], ['r24x-0747', 'r24x-0759'],
  ] },
  { event: 'ev-israel-un-strike', rationale: "同一军事事件：以军误击叙利亚境内联合国观察员哨所致维和人员伤亡", pairs: [
    ['r24x-0750', 'r24x-0761'], ['r24x-0750', 'r24x-0765'],
    ['r24x-0750', 'r24x-0766'],
  ] },
  { event: 'ev-gaza-police-deal', rationale: "同一协议事件：加沙和平委员会与埃及签署培训加沙新民警部队协议", pairs: [
    ['r24x-0768', 'r24x-0780'], ['r24x-0770', 'r24x-0780'],
    ['r24x-0777', 'r24x-0780'],
  ] },
  { event: 'ev-gaza-winter-storm', rationale: "同一灾害事件：加沙地带入冬强降雨已致逾 18 人死亡", pairs: [
    ['r24x-0769', 'r24x-0783'], ['r24x-0769', 'r24x-0786'],
  ] },
  { event: 'ev-macron-rebuke', rationale: "同一外交事件：马克龙反驳特朗普涉俄乌和平言论", pairs: [
    ['r24x-0803', 'r24x-0813'],
  ] },
  { event: 'ev-zelensky-paris', rationale: "同一外交事件：泽连斯基访法会晤马克龙寻求导弹防御援助", pairs: [
    ['r24x-0803', 'r24x-0811'], ['r24x-0803', 'r24x-0812'],
    ['r24x-0798', 'r24x-0811'], ['r24x-0798', 'r24x-0812'],
  ] },
  { event: 'ev-tiktok-fine', rationale: "同一处罚事件：欧盟对 TikTok 处以 19.1 亿欧元罚款（成瘾性设计）", pairs: [
    ['r24x-0025', 'r24x-0847'], ['r24x-0025', 'r24x-0853'],
    ['r24x-0025', 'r24x-0854'], ['r24x-0025', 'r24x-0855'],
    ['r24x-0025', 'r24x-0856'], ['r24x-0836', 'r24x-0847'],
    ['r24x-0836', 'r24x-0853'], ['r24x-0836', 'r24x-0854'],
    ['r24x-0836', 'r24x-0855'], ['r24x-0836', 'r24x-0856'],
  ] },
  { event: 'ev-eu-india-fta', rationale: "同一贸易事件：欧盟与印度签署自由贸易协定", pairs: [
    ['r24x-0051', 'r24x-0852'], ['r24x-0837', 'r24x-0852'],
    ['r24x-0838', 'r24x-0852'],
  ] },
  { event: 'ev-nyc-girl-release', rationale: "同一司法事件：纽约法官下令释放地铁袭击案被捕的 15 岁女孩", pairs: [
    ['r24x-0011', 'r24x-0156'],
  ] },
  { event: 'ev-china-car-ban', rationale: "同一立法事件：美国国会通过 2042 年前禁售中国汽车法案", pairs: [
    ['r24x-0049', 'r24x-0158'],
  ] },
  { event: 'ev-us-population', rationale: "同一统计事件：美国人口增长率创历史最低、迁出移民首超迁入", pairs: [
    ['r24x-0014', 'r24x-0160'],
  ] },
  { event: 'ev-nato-ukraine-support', rationale: "同一表态事件：北约秘书长吕特称支持乌克兰仍是首要任务", pairs: [
    ['r24x-0866', 'r24x-0870'],
  ] },
  { event: 'ev-typhoon-champi', rationale: "同一台风事件：超强台风蔷琵（Champi）逼近台湾/东海沿海", pairs: [
    ['r24x-0885', 'r24x-0896'], ['r24x-0885', 'r24x-0901'],
    ['r24x-0885', 'r24x-0900'],
  ] },
  { event: 'ev-typhoon-dolphin', rationale: "同一台风事件：台风白海豚（Dolphin）影响中国东部沿海、逾百万人转移", pairs: [
    ['r24x-0889', 'r24x-0899'], ['r24x-0890', 'r24x-0899'],
    ['r24x-0880', 'r24x-0899'], ['r24x-0881', 'r24x-0899'],
  ] },
  { event: 'ev-nba-gordon-trade', rationale: "同一交易事件：掘金将 Aaron Gordon 交易至快船", pairs: [
    ['r24x-0978', 'r24x-0997'], ['r24x-0980', 'r24x-0997'],
    ['r24x-0979', 'r24x-0997'],
  ] },
  { event: 'ev-nobel-chair-ousted', rationale: "同一机构事件：挪威议会正式罢免诺贝尔和平奖委员会主席", pairs: [
    ['r24x-0999', 'r24x-1013'], ['r24x-0999', 'r24x-1016'],
    ['r24x-1006', 'r24x-1013'], ['r24x-1006', 'r24x-1016'],
  ] },
  { event: 'ev-pillay-nobel', rationale: "同一颁奖事件：前联合国人权高专皮莱获诺贝尔和平奖并在典礼致辞", pairs: [
    ['r24x-1010', 'r24x-1018'],
  ] },
  { event: 'ev-copilot-growth', rationale: "同一财报事件：微软 Copilot 付费席位增速放缓、不再披露核心指标", pairs: [
    ['r24x-0397', 'r24x-0407'], ['r24x-0398', 'r24x-0407'],
  ] },
  { event: 'ev-ai-pact', rationale: "同一政策事件：微软与亚马逊加入白宫 AI 安全协议", pairs: [
    ['r24x-0028', 'r24x-0411'], ['r24x-0028', 'r24x-0414'],
    ['r24x-0447', 'r24x-0411'], ['r24x-0447', 'r24x-0414'],
    ['r24x-0448', 'r24x-0411'], ['r24x-0448', 'r24x-0414'],
    ['r24x-0449', 'r24x-0411'], ['r24x-0449', 'r24x-0414'],
  ] },
  { event: 'ev-meta-books', rationale: "同一调查事件：Meta 被曝购书扫描销毁以训练 AI 模型", pairs: [
    ['r24x-0423', 'r24x-0436'], ['r24x-0423', 'r24x-0438'],
    ['r24x-0423', 'r24x-0439'], ['r24x-0423', 'r24x-0440'],
  ] },
  { event: 'ev-qualcomm-layoffs', rationale: "同一裁员事件：高通证实全球裁员（含 Alphawave 约 5%）", pairs: [
    ['r24x-0602', 'r24x-0619'], ['r24x-0604', 'r24x-0619'],
    ['r24x-0612', 'r24x-0619'], ['r24x-0613', 'r24x-0619'],
    ['r24x-0603', 'r24x-0619'],
  ] },
  { event: 'ev-imf-ukraine', rationale: "同一融资事件：IMF 董事会下周批准对乌克兰新一轮 16 亿美元贷款", pairs: [
    ['r24x-0652', 'r24x-0660'], ['r24x-0656', 'r24x-0660'],
  ] },
  { event: 'ev-imf-poland', rationale: "同一建议事件：IMF 敦促波兰削减预算赤字以抵御冲击", pairs: [
    ['r24x-0651', 'r24x-0665'],
  ] },
  { event: 'ev-novalake-dieshot', rationale: "同一爆料事件：Intel Nova Lake 裸片照（die shot）首次曝光", pairs: [
    ['r24x-0580', 'r24x-0591'], ['r24x-0580', 'r24x-0592'],
  ] },
  { event: 'ev-trump-g20-ukraine', rationale: "同一言论事件：特朗普在 G20 记者会就结束俄乌战争表态", pairs: [
    ['r24x-0820', 'r24x-0814'], ['r24x-0800', 'r24x-0814'],
  ] },
  { event: 'ev-iphone18-dummy', rationale: "同一爆料事件：iPhone 18/18e 机模（dummy）曝光", pairs: [
    ['r24x-0536', 'r24x-0550'], ['r24x-0536', 'r24x-0551'],
    ['r24x-0536', 'r24x-0552'],
  ] },
  { event: 'ev-muse-enterprise', rationale: "同一计划事件：Meta 计划 2027 上半年推出 Muse 企业版", pairs: [
    ['r24x-0418', 'r24x-0429'], ['r24x-0427', 'r24x-0429'],
  ] },
  { event: 'ev-skydive-launch', rationale: "同一发布事件：OpenAI 发布 ChatGPT Skydive 电脑操控能力", pairs: [
    ['r24x-0513', 'r24x-0532'],
  ] },
  { event: 'ev-epstein-shredder-ai', rationale: "同一报道事件：AI 模型还原爱泼斯坦案碎纸机密件（FBI 22% vs 学生 86%）", pairs: [
    ['r24x-0518', 'r24x-0528'],
  ] },
  { event: 'ev-williams-speech', rationale: "同一讲话事件：纽约联储主席 Williams 关于通胀与政策的表态", pairs: [
    ['r24x-0629', 'r24x-0634'],
  ] },
  { event: 'ev-eu-sanctions-22', rationale: "同一制裁事件：欧盟通过对俄第 22 轮制裁", pairs: [
    ['r24x-0822', 'r24x-0850'],
  ] },
  { event: 'ev-epstein-veto-override', rationale: "同一政治事件：美国会推翻特朗普对爱泼斯坦法案的否决", pairs: [
    ['r24x-0001', 'r24x-0159'], ['r24x-0013', 'r24x-0159'],
  ] },
  { event: 'ev-burnham-plan', rationale: "同一政策事件：Burnham 十年计划（取缔上议院/权力下放/火车票价）", pairs: [
    ['r24x-0046', 'r24x-0161'], ['r24x-0068', 'r24x-0161'],
  ] },
  { event: 'ev-gansu-quake', rationale: "同一地震事件：甘肃会宁 5.8 级地震及震后严寒救援安置", pairs: [
    ['r24x-0905', 'r24x-0916'], ['r24x-0905', 'r24x-0926'],
    ['r24x-0909', 'r24x-0919'], ['r24x-0910', 'r24x-0919'],
    ['r24x-0911', 'r24x-0923'], ['r24x-0910', 'r24x-0923'],
  ] },
  { event: 'ev-nba-expansion', rationale: "同一联盟事件：NBA 扩军至 32 队与扩军选秀结构", pairs: [
    ['r24x-0982', 'r24x-0987'], ['r24x-0981', 'r24x-0987'],
    ['r24x-0981', 'r24x-0993'], ['r24x-0982', 'r24x-0993'],
  ] },
  { event: 'ev-nyc-amazon', rationale: "同一立法事件：纽约市议会通过监管亚马逊包裹配送的法案", pairs: [
    ['r24x-0441', 'r24x-0454'],
  ] },
  { event: 'ev-imf-argentina', rationale: "同一放款事件：IMF 批准向阿根廷发放 9 亿美元贷款", pairs: [
    ['r24x-0653', 'r24x-0663'], ['r24x-0653', 'r24x-0664'],
  ] },
]

/** ── different_event 难负例（真实报道对；同实体不同事件 / 型号年份差异 / 同主题不同事实 / 多义词） ── */
const DIFFERENT_EVENT_PAIRS = [
  ['r24x-0275', 'r24x-0287', "OpenAI 研究员引发 Hugging Face 黑客事件 vs Skydive 发布后被逆向"],
  ['r24x-0285', 'r24x-0435', "Newsweek 起诉 OpenAI 版权 vs 四州起诉 AI 公司安全风险"],
  ['r24x-0112', 'r24x-0435', "Anthropic 发布语音功能 vs 四州起诉"],
  ['r24x-0277', 'r24x-0393', "Anthropic 语音功能 vs 谷歌 Gemini 电脑操控免费开放"],
  ['r24x-0300', 'r24x-0313', "Apple 限制 Siri AI vs 苹果智能首秀尴尬"],
  ['r24x-0306', 'r24x-0319', "苹果 2026 免费应用榜 vs iPhone XS Max 列入停产"],
  ['r24x-0310', 'r24x-0313', "苹果暂停手表 AI 录音功能 vs 苹果智能首秀"],
  ['r24x-0536', 'r24x-0554', "iPhone 18 机模曝光 vs iPhone XS Max 停产（型号/年代差异）"],
  ['r24x-0537', 'r24x-0550', "iPhone $95 和解 vs iPhone 18 机模曝光"],
  ['r24x-0323', 'r24x-0335', "Cybercab 奥斯汀事故 vs Cybercab 介绍视频"],
  ['r24x-0325', 'r24x-0337', "现代车主接入特斯拉超充 vs 特斯拉辅助驾驶获欧盟批准"],
  ['r24x-0328', 'r24x-0341', "马斯克与芒格午餐 vs 中国新国标实体按键"],
  ['r24x-0351', 'r24x-0365', "加州被盗卡车发现 2 亿美元英伟达芯片 vs 鸿佰科技百片晶片失窃（同类型不同案件）"],
  ['r24x-0347', 'r24x-0359', "Lutnick 参议院听证为黄仁勋辩护 vs 竞争对手蚕食份额"],
  ['r24x-0349', 'r24x-0361', "英伟达供应链文件揭示 vs 芯片制造商逃避监管"],
  ['r24x-0353', 'r24x-0364', "英伟达 130 亿 Hugging Face 交易 vs 中国军方采购英伟达芯片"],
  ['r24x-0357', 'r24x-0367', "英伟达治理危机 vs N 卡后台日志写入"],
  ['r24x-0358', 'r24x-0369', "FISA 702 与英伟达案 vs GPU 租赁是否更赚钱"],
  ['r24x-0024', 'r24x-0178', "Lutnick 听证会拒责 vs 黄仁勋遭参议院质询（同公司不同听证）"],
  ['r24x-0465', 'r24x-0477', "议员出售全部 SpaceX 持仓 vs 马斯克否认博通合作"],
  ['r24x-0468', 'r24x-0480', "马斯克否认博通芯片报道 vs 儿童圣诞前拿股票"],
  ['r24x-0470', 'r24x-0482', "Grok 诉讼 vs 每人一股价值 152 美元"],
  ['r24x-0473', 'r24x-0486', "马斯克否认+承诺股票 vs 13 参议员质询宽带偏袒"],
  ['r24x-0474', 'r24x-0487', "ARK 看 46 万亿 SpaceX 利润 vs Grok 起诉"],
  ['r24x-0475', 'r24x-0488', "UBS 看涨 SpaceX vs 马斯克否认博通"],
  ['r24x-0476', 'r24x-0480', "UBS 35% 回调后看涨 vs 圣诞前拿股票"],
  ['r24x-0489', 'r24x-0501', "罗曼望远镜宇宙新图 vs NASA 挡住 99.9999% 星光"],
  ['r24x-0489', 'r24x-0502', "罗曼新图像 vs NASA 遭中文黑客攻击"],
  ['r24x-0492', 'r24x-0507', "众议院通过 NASA 授权法 vs 罗曼抵达 L2"],
  ['r24x-0513', 'r24x-0528', "Skydive 解释 vs 爱泼斯坦碎纸 AI 还原"],
  ['r24x-0513', 'r24x-0530', "Skydive 解释 vs 微信强制退出账号"],
  ['r24x-0513', 'r24x-0533', "Skydive 解释 vs GPT-6.3 看笔杆猜字"],
  ['r24x-0514', 'r24x-0532', "机器人脑发布 vs Skydive 重新定义 AI 操控电脑"],
  ['r24x-0517', 'r24x-0525', "Dots 登陆手表 vs ChatGPT 重大改版"],
  ['r24x-0517', 'r24x-0533', "Dots 登陆手表 vs GPT-6.3 笔杆猜字"],
  ['r24x-0394', 'r24x-0406', "Azure 宕机原因 vs Microsoft 365 恢复确认"],
  ['r24x-0397', 'r24x-0410', "Copilot 增长放缓 vs Copilot 负责人谈软件工程"],
  ['r24x-0399', 'r24x-0410', "Copilot 预测 NFL vs Copilot 负责人言论"],
  ['r24x-0402', 'r24x-0410', "Teams 心形表情致逮捕 vs Copilot 负责人"],
  ['r24x-0417', 'r24x-0430', "Muse Charm vs Muse 2 发布"],
  ['r24x-0417', 'r24x-0431', "Muse Charm vs Muse 实时语音"],
  ['r24x-0427', 'r24x-0430', "Muse 企业版 vs Muse 2 发布"],
  ['r24x-0443', 'r24x-0458', "Cramer 建议买亚马逊 vs CEO 万亿板块言论"],
  ['r24x-0450', 'r24x-0460', "超级周六促销 vs 中国商品开售即全球"],
  ['r24x-0579', 'r24x-0591', "Nova Lake 跑分泄露 vs 裸片照曝光（同产品不同爆料）"],
  ['r24x-0579', 'r24x-0593', "Nova Lake 跑分 vs Ultra 5 堆 22 核"],
  ['r24x-0580', 'r24x-0594', "Nova Lake 裸片 vs 18A-P 自产外包争议"],
  ['r24x-0580', 'r24x-0599', "Nova Lake 裸片 vs 供电接口就位"],
  ['r24x-0580', 'r24x-0590', "Nova Lake 裸片 vs BFC 后缀谜底"],
  ['r24x-0581', 'r24x-0593', "AMD 22 核 APU vs Intel Ultra 5 22 核"],
  ['r24x-0584', 'r24x-0596', "Lutnick 谈 Intel 交易 vs 美国索要三星股权"],
  ['r24x-0586', 'r24x-0596', "NFL 情报 vs 三星 15% 股权（intel 多义）"],
  ['r24x-0602', 'r24x-0615', "高通裁员 vs Snapdragon 8 笔记本处理器"],
  ['r24x-0607', 'r24x-0616', "高通机器人战略 vs Linux 主线内核"],
  ['r24x-0609', 'r24x-0622', "TSMC 2nm 德州厂 vs 高通 AI 协处理器"],
  ['r24x-0610', 'r24x-0614', "Amon 谈 6G vs CES 主题演讲"],
  ['r24x-0623', 'r24x-0624', "华为高通专利协议 vs 端侧 AI 创新"],
  ['r24x-0627', 'r24x-0645', "铜价周线上涨 vs 铜价累计跌近 20%（同主题相反事实）"],
  ['r24x-0629', 'r24x-0643', "Williams 谈进一步收紧 vs Hammack 谈还需加息（同机构不同官员）"],
  ['r24x-0632', 'r24x-0649', "Fed 官员警告 AI 金融稳定 vs 黄金明年 5000 美元"],
  ['r24x-0637', 'r24x-0647', "12 月 FOMC 会议纪要 vs 贝森特发声"],
  ['r24x-0724', 'r24x-0733', "黄金从两周低点上涨 vs 现货黄金失守 3670（相反行情）"],
  ['r24x-0708', 'r24x-0717', "比特币 45,000 附近 vs 跌破 46,000（不同价位点）"],
  ['r24x-0708', 'r24x-0719', "比特币 45k 挣扎 vs 再跌近 4%"],
  ['r24x-0705', 'r24x-0713', "Eric Trump 谈 American Bitcoin vs 特朗普家族企业损失 29 亿"],
  ['r24x-0699', 'r24x-0718', "加密 ETF 2027 流入难 vs 破解比特币密钥需 279 万亿年"],
  ['r24x-0661', 'r24x-0667', "IMF 洗劫特朗普财政部评论 vs 李强会见 IMF 负责人"],
  ['r24x-0652', 'r24x-0663', "IMF 对乌克兰融资 vs IMF 对阿根廷放款（同机构不同国家）"],
  ['r24x-0677', 'r24x-0696', "碳定价报告 vs 世行呼吁清洁增长"],
  ['r24x-0680', 'r24x-0694', "收入分类 vs 世行任命克雷默首席经济学家"],
  ['r24x-0859', 'r24x-0871', "欧洲官员担心俄数周内攻击北约 vs 普京驳斥入侵说法"],
  ['r24x-0860', 'r24x-0871', "把普京劝回悬崖 vs 普京驳斥荒唐"],
  ['r24x-0862', 'r24x-0874', "韩国看亚洲北约 vs 北约北极扩军"],
  ['r24x-0864', 'r24x-0877', "AI 强化北约网络防御 vs 俄海军司令谈北极"],
  ['r24x-0865', 'r24x-0879', "特朗普威胁政府停摆就撤军 vs 外交部反对北约渲染紧张"],
  ['r24x-0867', 'r24x-0878', "2026 峰会前两党支持 vs 四国采购爱国者拦截弹"],
  ['r24x-0751', 'r24x-0760', "古巴数十年来最困难一年 vs 安理会致敬古特雷斯"],
  ['r24x-0769', 'r24x-0785', "冬季风暴加深苦难 vs 以军袭击帐篷 3 死 8 伤"],
  ['r24x-0795', 'r24x-0810', "俄运营商用 AI 诱骗外国人参战 vs F-16 集体趴窝"],
  ['r24x-0798', 'r24x-0804', "马克龙承诺拦截器 vs 国务院谈欧洲安全框架"],
  ['r24x-0801', 'r24x-0809', "换俘是谈判进展 vs 俄核问题民调"],
  ['r24x-0816', 'r24x-0826', "东南亚人被骗参战 vs 普京谈俄罗斯威胁论"],
  ['r24x-0817', 'r24x-0827', "俄攻势战役评估 vs 普京回应北约遏制"],
  ['r24x-0819', 'r24x-0829', "共和党批评特朗普对俄姿态 vs 印度造核潜艇"],
  ['r24x-0821', 'r24x-0830', "卢卡申科威胁发射奥列什尼克 vs 被扣俄记者获释"],
  ['r24x-0824', 'r24x-0832', "俄用硅谷 AI 诱骗 vs 俄交付首批光刻机"],
  ['r24x-0825', 'r24x-0833', "白俄边境换俘 vs 俄燃料短缺加剧"],
  ['r24x-0887', 'r24x-0898', "BAE 台风战机合同 vs 台风巴威登陆（Typhoon 多义）"],
  ['r24x-0905', 'r24x-0921', "甘肃地震 vs 印尼萨武海 5.9 级"],
  ['r24x-0905', 'r24x-0922', "甘肃会宁 vs 新疆乌恰 3.0 级"],
  ['r24x-0913', 'r24x-0924', "金字塔抗震设计 vs 网传定西地震不实"],
  ['r24x-0906', 'r24x-0918', "阿拉斯加 Minto 地震 vs 网传濮阳地震不实"],
  ['r24x-0951', 'r24x-0968', "联赛杯半决赛抽签 vs 曼城联赛杯 5-0"],
  ['r24x-0952', 'r24x-0965', "切尔西 3-0 利物浦战报 vs 第 16 轮赛程"],
  ['r24x-0976', 'r24x-0988', "Perkins 称湖人力争冠 vs 沃兰迪登陆 NBA"],
  ['r24x-0983', 'r24x-0990', "2027 模拟选秀 vs 开拓者步行者中国赛预热"],
  ['r24x-0984', 'r24x-0995', "Kawhi 惩罚盲区 vs 弗拉格率独行侠胜网队"],
  ['r24x-0986', 'r24x-0998', "Kawhi 交易批评 vs 约基奇莫兰特罚款"],
  ['r24x-0978', 'r24x-0990', "Gordon 交易 vs 中国赛封面（同联盟不同事件）"],
  ['r24x-1001', 'r24x-1019', "AI 查百万论文 vs 诺贝尔奖得主出席腾冲论坛"],
  ['r24x-1002', 'r24x-1020', "Baker 论文被标记 vs 诺贝尔奖得主谈 2018 经济"],
  ['r24x-1003', 'r24x-1021', "Baker 随机数据指控 vs 诺贝尔奖 10 月 5 日揭晓"],
  ['r24x-1007', 'r24x-1012', "牛仔靴配一切 vs 2026 诺贝尔奖获得者"],
  ['r24x-0999', 'r24x-1011', "和平奖主席被罢免 vs 华人科学家热门（同机构不同事件）"],
  ['r24x-0544', 'r24x-0533', "同模型 GPT-6.3 Astra 的两个不同能力演示（猜 iPhone PIN vs 看笔杆猜字）"],
  ['r24x-0279', 'r24x-0290', "OpenAI 解决百万美元数学问题 vs GPT-6.3 连续工作 24 小时"],
  ['r24x-0007', 'r24x-0168', "Anthropic 公布数百项潜在生物 AI 发现 vs AI 发展时代言论"],
  ['r24x-0307', 'r24x-0320', "iPhone $95 和解金申领 vs iPhone 6s Plus 停产"],
  ['r24x-0538', 'r24x-0551', "华为 Pura X Max 对比 iPhone Duo vs iPhone 18 机模上手"],
  ['r24x-0324', 'r24x-0336', "Robotaxi 车队超 1500 辆 vs Tesla 英文页把中国列入 FSD 订阅地区"],
  ['r24x-0334', 'r24x-0336', "特斯拉申请加州无人驾驶测试许可 vs FSD 中国订阅"],
  ['r24x-0356', 'r24x-0366', "英伟达迎政府调查年 vs 暂停向中国客户供应芯片"],
  ['r24x-0469', 'r24x-0481', "Grok 致赌债自杀诉讼 vs SpaceX 股票进特朗普账户"],
  ['r24x-0513', 'r24x-0525', "Skydive 是什么 vs ChatGPT Chat 与 Work 合一改版"],
  ['r24x-0514', 'r24x-0527', "Physical Intelligence 机器人脑 vs Dots 登陆 Apple Watch"],
  ['r24x-0517', 'r24x-0528', "Dots 登陆手表 vs 爱泼斯坦碎纸还原"],
  ['r24x-0517', 'r24x-0530', "Dots 登陆手表 vs 微信强制退出"],
  ['r24x-0417', 'r24x-0429', "Muse Charm 硬件评测 vs Muse 企业版计划"],
  ['r24x-0421', 'r24x-0430', "Muse Realtime Voice vs Muse 2 发布"],
  ['r24x-0423', 'r24x-0433', "Meta 撕书训练 AI vs 员工 AI 限额"],
  ['r24x-0579', 'r24x-0595', "Nova Lake 跑分 vs 18A-P 工艺变化"],
  ['r24x-0579', 'r24x-0599', "Nova Lake 跑分 vs DDR5 供电接口"],
  ['r24x-0580', 'r24x-0595', "Nova Lake 裸片 vs 工艺有变"],
  ['r24x-0582', 'r24x-0597', "Intel 为韩厂提供设计服务 vs 超线程勘误回应"],
  ['r24x-0605', 'r24x-0615', "三款新骁龙芯片 vs SD 8 Elite 笔记本"],
  ['r24x-0606', 'r24x-0618', "高通股票驱动因素 vs 内部人士售股"],
  ['r24x-0675', 'r24x-0689', "蒙古教育 AI vs 世行下调菲律宾增长"],
  ['r24x-0679', 'r24x-0693', "乌克兰重建评估 vs 张文才会见"],
  ['r24x-0684', 'r24x-0692', "哈萨克铁路 vs 世行前副行长谈中国能源"],
  ['r24x-0746', 'r24x-0756', "白宫解雇联合国副特使 vs 秘书长遴选难产"],
  ['r24x-0748', 'r24x-0756', "Burnham 押注阿联酋候选人 vs 秘书长遴选难产"],
  ['r24x-0750', 'r24x-0757', "以军误击联合国哨所 vs 中方强烈谴责以军"],
  ['r24x-0800', 'r24x-0804', "特朗普谈普京泽连斯基 vs 国务院声明"],
  ['r24x-0803', 'r24x-0804', "马克龙反驳特朗普 vs 国务院声明"],
  ['r24x-0818', 'r24x-0828', "特朗普官员与俄外长笑饮 vs 普京年终摊牌"],
  ['r24x-0882', 'r24x-0893', "Volt Typhoon 黑客组织 vs 台风路径怎样算出来（Typhoon 多义）"],
  ['r24x-0905', 'r24x-0904', "甘肃会宁 5.8 级 vs 新疆乌恰 3.9 级"],
  ['r24x-0914', 'r24x-0920', "巴拿马 7.7 级 vs 中美洲 3.6 级"],
  ['r24x-0953', 'r24x-0966', "利物浦告负 vs 英超总身价 141.6 亿"],
  ['r24x-0985', 'r24x-0996', "Kawhi 被 ice out vs NBA 官宣 2027 中国赛"],
  ['r24x-0982', 'r24x-0991', "NBA 扩军选秀结构 vs 2027 中国赛官宣"],
  ['r24x-1005', 'r24x-1011', "Soussana 获提名 vs 九位华人科学家热门"],
  ['r24x-1009', 'r24x-1014', "Mukwege 谈埃博拉 vs 硖合宪三获化学奖"],
  ['r24x-1010', 'r24x-1014', "皮莱和平奖致辞 vs 化学奖揭晓（同典礼不同奖项）"],
]

// ── 构建逻辑 ─────────────────────────────────────────────────────────────────

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

/** 清理 Google News 标题尾部媒体名残留（还原真实标题）。 */
function cleanTitle(title) {
  let t = title.trim()
  // 尾部 " - Publisher"（1-4 词、不以句末标点结尾）
  t = t.replace(/\s+-\s+[^\s]{2,20}(\s+[^\s]{2,20}){0,3}$/, (m) => {
    return /[.。!?！？]$/.test(m.trim()) ? m : ''
  })
  // 尾部微博式 "_标签"
  t = t.replace(/_[^_\s]{2,12}$/, '')
  return t.trim()
}

const snapshot = readFileSync(RAW, 'utf8')
if (sha256(snapshot) !== '3dfd84d9dd9de4a91dbffb54eb5a24497698f3060faa2764c8880ef21b2d6fd9') {
  throw new Error('Raw feed snapshot changed. Review and re-annotate before using positional IDs.')
}
const raw = JSON.parse(snapshot)
const byId = new Map(raw.items.map((i) => [i.id, i]))

function requireItem(id) {
  const item = byId.get(id)
  if (!item) throw new Error('Missing raw item: ' + id)
  return item
}

// 收集全部引用条目
const usedIds = new Set()
for (const cluster of SAME_EVENT_CLUSTERS) {
  for (const [a, b] of cluster.pairs) { usedIds.add(a); usedIds.add(b) }
}
for (const [a, b] of DIFFERENT_EVENT_PAIRS) { usedIds.add(a); usedIds.add(b) }

// 生成 items（保持原 ID，清理标题）
const items = [...usedIds].sort().map((id) => {
  const it = requireItem(id)
  return {
    id: it.id,
    lang: it.lang,
    title: cleanTitle(it.title),
    excerpt: it.excerpt,
    url: it.url,
    publisher: it.publisher,
    publishedAt: it.publishedAt,
    collectedAt: raw.collectedAt,
  }
})

// 生成 pairs（dev 70 / holdout 30，事件簇整体切分防泄漏）
const dev = []
const holdout = []
let pairSeq = 0
for (const cluster of SAME_EVENT_CLUSTERS) {
  const split = Number.parseInt(sha256(cluster.event).slice(0, 8), 16) % 100 < 70 ? 'dev' : 'holdout'
  for (const [a, b] of cluster.pairs) {
    const pair = {
      id: 'r24xl-' + String(++pairSeq).padStart(4, '0'),
      split,
      event: cluster.event,
      itemA: a,
      itemB: b,
      label: 'same_event',
      rationale: cluster.rationale,
    }
    ;(split === 'dev' ? dev : holdout).push(pair)
  }
}
for (const [a, b, rationale] of DIFFERENT_EVENT_PAIRS) {
  const pid = a + '|' + b
  const split = Number.parseInt(sha256(pid).slice(0, 8), 16) % 100 < 70 ? 'dev' : 'holdout'
  const pair = {
    id: 'r24xl-' + String(++pairSeq).padStart(4, '0'),
    split,
    event: null,
    itemA: a,
    itemB: b,
    label: 'different_event',
    rationale,
  }
  ;(split === 'dev' ? dev : holdout).push(pair)
}

// 校验：全部对必须跨语（en-zh）
const langErrors = []
for (const p of [...dev, ...holdout]) {
  const a = requireItem(p.itemA)
  const b = requireItem(p.itemB)
  if (a.lang === b.lang || a.lang !== 'en' || b.lang !== 'zh') {
    langErrors.push(p.id + ' ' + p.itemA + '(' + a.lang + ') x ' + p.itemB + '(' + b.lang + ')')
  }
}
if (langErrors.length) {
  console.error('Cross-lingual violations:')
  for (const e of langErrors) console.error('  ' + e)
  throw new Error(langErrors.length + ' pairs are not en-zh')
}

const pairs = { dev, holdout }
const manifest = {
  version: 1,
  collectedAt: raw.collectedAt,
  methodology: 'Real public en-zh report pairs collected from open RSS feeds (BBC/NPR/CNBC/TechCrunch/Ars Technica/IT之家/爱范儿/Solidot) and Google News RSS bilingual entity queries. Every pair manually annotated with rationale by the R24 executor after reviewing real headlines/excerpts. No synthetic samples; no copies from the frozen R17 600-pair set (zero-overlap enforced by scripts/check-r24-xlingual-overlap.mjs). Same-event clusters are kept whole within one split to prevent event-level leakage.',
  split: { method: 'same-event clusters and pair ids hashed (SHA-256 first 8 hex % 100 < 70 -> dev); holdout never used for tuning', boundary: 'deterministic hash' },
  counts: {
    items: items.length,
    totalPairs: dev.length + holdout.length,
    dev: { total: dev.length, positives: dev.filter((p) => p.label === 'same_event').length, negatives: dev.filter((p) => p.label === 'different_event').length },
    holdout: { total: holdout.length, positives: holdout.filter((p) => p.label === 'same_event').length, negatives: holdout.filter((p) => p.label === 'different_event').length },
    sameEventClusters: SAME_EVENT_CLUSTERS.length,
  },
  sources: raw.sources.map((s) => ({ id: s.id, publisher: s.publisher })),
  gnEntities: raw.gnEntities,
  failures: raw.failures,
}

mkdirSync(OUT, { recursive: true })
const itemsContent = JSON.stringify(items, null, 1) + '\n'
const pairsContent = JSON.stringify(pairs, null, 1) + '\n'
const manifestContent = JSON.stringify(manifest, null, 2) + '\n'
writeFileSync(join(OUT, 'items.json'), itemsContent, 'utf8')
writeFileSync(join(OUT, 'pairs.json'), pairsContent, 'utf8')
writeFileSync(join(OUT, 'manifest.json'), manifestContent, 'utf8')

const sums = [
  'sha256  items.json    ' + sha256(itemsContent),
  'sha256  pairs.json    ' + sha256(pairsContent),
  'sha256  manifest.json ' + sha256(manifestContent),
].join('\n')
writeFileSync(join(OUT, 'SHA256SUMS'), sums + '\n', 'utf8')

console.log('items: ' + items.length)
console.log('pairs: total=' + manifest.counts.totalPairs + ' dev=' + manifest.counts.dev.total + ' (P' + manifest.counts.dev.positives + '/N' + manifest.counts.dev.negatives + ') holdout=' + manifest.counts.holdout.total + ' (P' + manifest.counts.holdout.positives + '/N' + manifest.counts.holdout.negatives + ')')
console.log('same-event clusters: ' + SAME_EVENT_CLUSTERS.length)
console.log(sums)

if (process.argv.includes('--check') && sums !== readFileSync('tests/fixtures/r24-xlingual/SHA256SUMS', 'utf8').trim()) {
  throw new Error('Rebuilt fixture checksums differ')
}
