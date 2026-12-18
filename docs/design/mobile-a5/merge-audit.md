# GlassNews · Mobile A5 W1 合并语义审计

W1 开始前检查：仅在移动工作树开发；移动 W0=062e213，桌面经用户确认的 c17fed5，公共基点 dd19aa2。两棵工作树开始时干净（桌面仅核对已跟踪项）；保留两条历史，以普通双亲合并引入桌面，不重写提交。

## 执行清单

- [x] 包清单：脚本取并集；保留移动 A1–A4 的 21 个原有运行时依赖，不新增；Electron 使用桌面精确钉 45.8.2；桌面 R24 的既有覆盖、移动 A4 的既有例外均保留，不改变最小发布年龄，不增临时例外。
- [x] 重新生成锁文件，单独记录年龄策略、版本和验证结果，不拼接冲突锁文件。到期前仅把已有安装的定向检查标为诊断证据，不能代替冻结安装。
- [x] 审计移动改过的 47 个 electron/ 路径的双边 diff，特别核对桌面证据护栏、评论存储故障、安全模式/限流、SQLite 本地同步、LAN/R23/稳定性 IPC、窗口桥接和备份 v4 的 data.r23。保持 R24 既有跨语行为和 R25 研究分离，保留 R25 后的拖拽修正和桌面 R6 自动化。
- [x] 双端资料与四语字典取并集，保留桌面 R23–R25 的契约和旧冻结提醒，待 W6 正式改写双端规则。
- [x] 按 W1 合并门禁记录通过、失败与未执行，区分 W0 已知 R22 未跟踪素材前提与新回归。不读或复制受保护的素材，不使用发布、外部评分、真实账号、密钥或 Codex。
- [x] 备份互通缺口只记录，交 W2 只读审查和后续缺陷流程；手机不迁移桌面新功能。

## 证据

W1 尚未开始合并或运行门禁。原始证据保存在已忽略的 artifacts/mobile-a5/w1/，仓库只存摘要。

## 实际语义落点

dd19aa2 → 513b2ce 涉及 47 个 electron/ 路径：以下 7 个有桌面侧改动，已逐段核对，其他 40 个路径与移动原版 Git blob 完全相同。23 个重叠路径、13 个文本冲突全部解决。

| 双边改动 | 合并保留 |
| --- | --- |
| electron/backend/provider.ts | 共享提示词构造、桌面注入代理路由与 R23 证据警示/可选缓存评论隔离共存；不改变手机提示词默认文本。 |
| electron/backend/comments/cache-store.ts | 共享缓存键/TTL/单次请求；SQLite 写门卫仍在桌面，故障上报，写失败不误报。 |
| electron/backend/local-sync-merge.ts | 桌面高亮 category 读、写、新增、更新与移动 bookmark/tracking 同步共存；未因实体合并剥掉 category。 |
| electron/backend/sync-engine.ts | 共享 DOM 注入，保留桌面按域限流、注入 fetch 及安全模式不跑 web-watch。 |
| electron/ipc/r21-ecosystem-ipc.ts | A4 工作区收藏/关注同步与桌面 HTML/PDF 深链显式开关均保留。 |
| electron/ipc/index.ts / electron/preload.ts | LAN、R23、稳定性三套注册、预加载桥均保留；声明同时保留 LAN/stability。 |

- local-sync-engine 无桌面侧变动，保留 A4 工作区适配；桌面备份 v4 / data.r23 各实现文件与 c17fed5 逐字节一致。移动原 v4 格式与 R23 区块的互通语义交给 W2 审查：未把缺失区块伪装为桌面全量备份。
- 真实 W1 浏览器回归：移动 sources-bridge 之前引用桌面聚类；并入后，桌面跨语词典需要 Node 的 zlib，启动移动页面即失败（本地 Chrome 7 项原样失败）。把移动引用指向迁移的 513b2ce R22 聚类，算法、词典和阈值不变，只有入口和导入位置调整；未加依赖或把 R24/R25 新跨语功能移植到手机。保留原始失败增加平台分界与匹配回归，重跑完整浏览器门禁。
- R25 的聚类、词典、事件谓词和生成器 8 路与 ae3d08a 一致；拖动修复与 R6 工具与 c17fed5 一致。不重跑 R25 已封存研究审计。
- 四语字典注册取两边并集；桌面备份/MCP/SQLite、移动 schema/6 权限/8 原生桥未升级。光学组件与移动业务、原生代码不改动。
- 保留桌面 R22 严格断言，不沿用 A4 遇缺 .miora 时改检查 PNG 的退路。旧手机组件已重构，新增移动分享和未完成 BYOK URL 的实际行为断言，保证纯文本不生成假地址、未完成 URL 不删提供方；保留桌面原有门禁。A5 专项新增提示词、故障门卫、同步双侧互操作及移动聚类平台分界四条。

### 40 个桌面基线无变化的移动改动路径

- electron/backend/article-blocks.ts
- electron/backend/briefing.ts
- electron/backend/comments/aggregator.ts
- electron/backend/comments/fetcher.ts
- electron/backend/comments/providers-cn.ts
- electron/backend/comments/providers-global.ts
- electron/backend/comments/sanitize.ts
- electron/backend/comments/types.ts
- electron/backend/dom-parser-node.ts
- electron/backend/feed-discovery.ts
- electron/backend/feed-sync-protocols.ts
- electron/backend/front-page.ts
- electron/backend/lan-transfer-server.ts
- electron/backend/lifecycle.ts
- electron/backend/local-sync-engine.ts
- electron/backend/net-client.ts
- electron/backend/podcast-audio.ts
- electron/backend/provenance.ts
- electron/backend/reading-stats.ts
- electron/backend/report-diff.ts
- electron/backend/report-history.ts
- electron/backend/rumor-engine.ts
- electron/backend/search-watch-engine.ts
- electron/backend/sources/cn/aibase.ts
- electron/backend/sources/cn/cls.ts
- electron/backend/sources/cn/helpers.ts
- electron/backend/sources/cn/hupu.ts
- electron/backend/sources/global/anthropic.ts
- electron/backend/sources/global/github.ts
- electron/backend/sources/global/hf-papers.ts
- electron/backend/sources/global/polymarket.ts
- electron/backend/sources/global/reddit.ts
- electron/backend/sources/types.ts
- electron/backend/url-safety.ts
- electron/backend/watch-net.ts
- electron/backend/web-watch-engine.ts
- electron/backend/webdav-client.ts
- electron/backend/weekly-review.ts
- electron/free-translation.ts
- electron/ipc/lan-transfer-ipc.ts
