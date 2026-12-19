# GlassNews 当前开发状态（桌面 R1–R26 / 移动 A1–A5 · 严格零发布）

## Stage R26 当前进度（架构瘦身 · 信源体检 · 聚类精度调优）

- **阶段状态**：已按审批方案开账；**Wave W0–W4 已完成，W2.5 开发工具建设已提交（`fa86634`），W3 提交 `6878efe`，W4 基于 W3 本地提交，W5–W6 未开始**。基线提交 `4cb4549`（本地 `main`，Mobile A5 W7 并入后的基线），W0 提交 `2f610e1`。版本保持 `0.1.1` 开发态，SQLite schema v23、Backup v4、MCP 51 Tools / 9 Resources / 7 Prompts 不变；严格零 `git push` / `git tag` / GitHub Release；本阶段不生成 `release/r26/` 桌面安装包。`docs/assets/social-preview.miora` 保持未跟踪原样。
- **现行入口**：[简报](../docs/design/r26/brief.md) · [交接](../docs/design/r26/spec-handoff.md) · [实施计划](../docs/design/r26/implementation-plan.md) · [验收账本](../docs/design/r26/acceptance.md) · [核心合拢与瘦身 ADR](../docs/adr/r26-core-unification-and-slimming.md) · [信源体检与聚类调优 ADR](../docs/adr/r26-source-health-and-clustering-tuning.md)
- **W0 交付与实测**（2026-12-19）：账本立项（CURRENT / AGENTS / SPEC 与 R26 六份文档）；修复 3 项门禁毛刺（`generate-skill-docs.mjs --check` 的 CRLF 归一、`r22-sources-and-directory.test.ts` 受保护素材 `existsSync` 守卫、`inferWebWatchSelectors` 去除重复全文档 DOM 查询且结果哈希一致、元素查询 604 → 364）；基线快照 `artifacts/r26/w0-baseline.json` 与 `release/r16..r25` 顶层哈希清单；`pnpm typecheck`、`pnpm verify:skill-sync`、`pnpm verify:r22`、`node scripts/check-redline-coverage.mjs`、`node scripts/check-markdown-links.mjs` 全部 PASS；`pnpm test` 默认并发 3 次均为既有 R9/R20 计时断言在并发压力下偶发超标（原断言未改，与 R25 记录同类），受控 `pnpm test --maxWorkers=2` 退出 0（221 文件 / 1437 用例通过 / 22 跳过）。详见[验收账本](../docs/design/r26/acceptance.md)。
- **W1 交付与实测**（2026-12-19）：聚类内核合拢至纯 TS `src/core/clustering/`（`types / ontology / features / scoring / xlingual-engine / candidate-index / category-and-heat / index`，0 Node/Electron 导入）；`xlingual-engine.ts` 通过 `configureXlingualLexicon(...)` 注入词典，未注入时返回 `null`；`electron/backend/clustering.ts`、`clustering-xlingual.ts`、`clustering-features.ts`、`clustering-ontology.ts` 收敛为 1–19 行装配/兼容层；删除 `src/core/clustering-r22/`（1,810 行）并将 `src/core/sources-bridge.ts` 指向 `./clustering`；`scripts/build-entity-lexicon.mjs` 改读新本体路径。修复 `source-quality.ts` `last_error_kind` → `error_kind` 与 `SourceHealthCheckupPanel.tsx` 未定义 `global`（改为 `sources.networkMode === 'global'`），新增 `tests/r26-clustering-core.test.ts`、`tests/r26-w1-regressions.test.ts` 回归；`tests/mobile-a5/w1-merge-contract.test.ts` 首例身份断言随 D1 合拢改为等价行为契约（桌面注入后 `xlingual=true`；未注入核心模块图返回 `null`/空集）。`pnpm typecheck`、`pnpm verify:mobile:a1`–`a5`（23/26/35/36/237 全绿）、`pnpm mobile:sync`（首屏入口 502,319 B 基线不变 ≤ 510 KB、0 Node/Electron 导入、跨语词典未入包）、`pnpm verify:r16`（39）与 `verify:r18:quality` / `verify:r24:quality`（报告指标与基线逐比特一致）全部 PASS；另跑 `verify:r17/r18/r23/r25`、`pnpm build`、`pnpm test --maxWorkers=2`（223 文件 / 1443 通过 / 22 跳过）全绿。详见[验收账本](../docs/design/r26/acceptance.md)。

- **W2 交付与实测**（2026-12-19，基于 W1 `f4999b0`） 十个入口与八份 CSS 子表均满足上限。迁移与 IPC 已归并，旧路径兼容。全仓 React Doctor 本地 38 条可维护性警告，错误、安全、无障碍均为 0，官方分 NOT_RUN。类型、构建、四语、技能同步、全量单测（1,443 通过、22 跳过）与 40 组实窗均通过。移动 Web 构建入口 502,545 B。见[验收账本](../docs/design/r26/acceptance.md)。W2 收口后经 W2.5 工具建设提交 `fa86634` 进入 W3。

- **W3 交付与实测**（2026-12-20，基于 W2.5 `fa86634`）：升级 `scripts/probe-sources.mjs`（新鲜度/僵尸、时间完整率、导语、URL 内重复、重定向/域名漂移、`--sample-readability`、`--rounds 2` 结构性/瞬时分类、跨目录重复审计；修复非 DOM 运行时 `dom-parser-node` 加载）并产出修前基线 `artifacts/r26/probe-before.json`：244 行 242 通过（默认 56/56 通过；源包 92/93、目录 98/99；僵尸 10 行；缺时 3 个非 observation-only 源）。按两轮结论做 1:1 维护：`meituan-tech` 改 `atom.xml`；`nikkei-asia`→`economic-times-markets`、`hiphopdx`→`spin`（`RSS_CATALOG_VERSION` 4→5 + `RETIRED_RSS_PRESETS` 登记旧 URL）；`pack-nhk-news`/`pack-gl-googlesec` 换现网规范地址；`pack-cn-sspai`+`dir-cn-sspai`→`pack-cn-cnblogs`+`dir-cn-cnblogs` 消除与默认 sspai 适配器重复拉取；`dir-cn-juejin`→`dir-cn-cnbeta`，`dir-gl-googlesec` 换新址，7 个全球僵尸目录项 1:1 换为同层同语同分类新源（Ahead of AI / Interconnects / MIT News AI / BBC 播客 / UX Coffee / 字谈字畅 / 동아일보），共维护 10 个目录项；默认 CN 27 / 全球 56、11 源包、99 目录、37 组包↔目录镜像保持不变。`feed-parser.ts` 增加 `issued`/`modified` 与时区/点分/斜杠/中文日期归一；`zhihu_daily` 切 `daily.zhihu.com`；修复 SSPai/Juejin/ThePaper/Dongqiudi 4 路评论 Provider 真实响应漂移；`syncBackendAll` 按 URL 去重。升级 `scripts/probe-comments.mjs` 为“公开入口取真实最新条目 → 探评论接口”，`fallback_sample`/0 评论不计 `PASS`，实网 **12/12 PASS**（`artifacts/r26/probe-comments-r26.json`，0 回退样本）。重跑两轮探针 **244/244 通过**（默认 56/56、源包 93/93、目录 99/99；稳定 242、间歇 2；僵尸 0、unknown 0，缺时仅 6 个 observation-only 适配器），重锁 `tests/fixtures/sources-probe.json`（244 行 0 失败）。`pnpm typecheck`、`pnpm test --maxWorkers=2`（225 文件 / 1457 用例通过 / 22 跳过）、W3 定向 11 文件 95 用例、`verify:i18n`、`verify:r22`、`verify:skill-sync` 全绿；原始日志在 `artifacts/r26/logs/w3-*.log`。详见[验收账本](../docs/design/r26/acceptance.md)。

- **W4 交付与实测**（2026-12-20，基于 W3 `6878efe`）：扩展 `src/contracts/r9.ts` 可选健康字段与 `electron/backend/source-health.ts`：`probeBackendSources` 纳入已启用可选源包（遵守网络模式与 `disabledPackSources`）、RSS 读取已存 etag/last_modified 发送 304 条件请求并计入 `summary.notModified`（不回写校验器）、返回 `newestItemAgeDays` / `stale(>30d)` / `missingTimeCount`（`observation-only` 源不参与缺时统计）；`source-quality.ts` 增加本地停更估算（`newestItemAgeDays` / `stale` / `missingTimeCount`）。设置页 `SourceHealthCheckupPanel` 轻量展示「停更 >30 天 / 缺少发布时间 / 304 未变更」与异常条目单源复测，`SourcesSection`/`SourcePacksPanel` 为已启用源包源接入单源复测，`SourceQualityPanel` 展示本地停更/缺时微标，0 新增 `[data-glass-host]`；四语新增 5 键同步。新增 `tests/r26-w4-runtime-source-health.test.ts` 8 项；定向 4 文件 28 用例、`pnpm typecheck`、`pnpm verify:i18n`（469 文件）、`pnpm build`、`pnpm test --maxWorkers=2`（226 文件 / 1465 通过 / 22 跳过）、行数门禁与 React Doctor 本地 38 警告（0 error/security/a11y）全部通过；原始日志在 `artifacts/r26/logs/w4-*.log`。详见[验收账本](../docs/design/r26/acceptance.md)。

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 账本立项、基线快照与 3 项门禁毛刺 | 已完成（本地提交） |
| W1 | 聚类内核合拢 `src/core/clustering/` + 实锤 Bug/孤岛清理 | 已完成（本地提交） |
| W2 | 桌面十大巨文件拆瘦 + Schema/IPC 域归并 + React Doctor ≤ 40 | 已完成（本地提交） |
| W3 | 多维信源/评论探针 + 解析器修复 + 1:1 源表维护重锁 | 已完成（基于 W2.5 `fa86634` 本地提交） |
| W4 | 运行时信源健康闭环与设置页轻量增强 | 已完成（基于 W3 `6878efe` 本地提交） |
| W5 | 聚类三轨调优 + Embedding 真接线 + R26 端到端基准 | 未开始 |
| W6 | 全量双端硬门禁、串行实窗、离线 Android 回归与收口 | 未开始 |

## Mobile A1–A5（已并入本地 main）

- **Mobile A5 W7 已并入本地 `main`（`4cb4549`，2026-12-19）。** 合并提交 `4cb4549` 将 `mobile` 的 W7 复核提交 `51a7213` 并入 `main` 的 `727309f`；未 push、未打 tag、未建 Release，`docs/assets/social-preview.miora` 保持未跟踪原样且未纳入提交。并入前复核门禁与 NOT_RUN 见 [A5 验收](../docs/design/mobile-a5/acceptance.md)。
- **W7 并入前复核（历史，随后已并入 `main`）。** 用户确认保留本地 `main` 的 R25 CURRENT 澄清段落，已单独提交为 `727309f`（M1，仅改 `plans/CURRENT.md`）；`docs/assets/social-preview.miora` 保持未跟踪、原样且不纳入提交。M1 已普通合入 `mobile` 为 `1676319`（M2，零冲突，`plans/CURRENT.md` 同时保留双端状态与 R25 澄清）。在 M2 重跑完整门禁：typecheck、build、R17–R25（R22 仅既有 ENOENT 红灯）、mobile A1–A5 237/237、i18n、行数/红线/链接、mobile:sync（首屏 502,274/819,200 B，0 woff/8 woff2）、E2E 17/17、React Doctor 本地 0 错误、精确离线 Android 构建（JVM 60/60、七权限、未签名、法律材料）通过；全量 Vitest 默认并发 1435 通过/2 失败（既有 R22 素材 ENOENT + R9 默认并发偶发性能断言 447.23ms > 250ms），受控 `--maxWorkers=2` 1436 通过/1 失败/22 跳过（仅既有 R22），`verify:skill-sync` 工作树 CRLF 原始失败但精确 LF blob 复核 PASS（51/9/7），`verify-android-device.ps1` NOT_RUN（退出码 2）。详见 [W7 并入前复核](../docs/design/mobile-a5/acceptance.md)。该时点并入 `main` 的 `--no-ff` 合并尚未执行，随后已由 `4cb4549` 完成并入，仍严格零发布。
- **W6 已完成（历史）。** 仅在 `mobile` 完成双端门禁复测、未签名 Debug/Release/androidTest 构建交接与双端规范收口；未合并 `mobile` 到 `main`，未 push/tag/Release，未动桌面工作树既有改动。规范见 [SPEC](SPEC.md)，逐项实测、两处既有红灯与环境边界及 NOT_RUN 见 [W6 验收](../docs/design/mobile-a5/acceptance.md)，未签名产物 SHA-256、签名指南与发版前置见 [发布交接](../docs/design/mobile-a5/release-handoff.md)。代码与产物基线 `7ac4f9b`：typecheck、桌面不退化门禁、mobile A1–A5（237/237）、构建、四语、行数与红线、mobile:sync（首屏 502,274/819,200 B）、E2E 17/17、React Doctor 本地 0 错误、精确离线 Android 构建与七权限/未签名/法律材料双核验均通过；Android JVM 60/60，`verify-android-device.ps1` 为 NOT_RUN（退出码 2）。全量 Vitest 与 `verify:r22` 仍有 W0/W1 既有 R22 受保护未跟踪素材 ENOENT 红灯（非合并引入、未改断言），`verify:skill-sync` 工作树受 CRLF 影响但精确 LF Git blob 复核 PASS（51/9/7）。W5 保留的公网 0/3、旋转、LAN 配对、外屏重排与真机项目仍为 NOT_RUN；七权限基线见 [SPEC](SPEC.md)。

## A5 历史进度

- **W5 已附未验项收口。** 先读 [W5 验收](../docs/design/mobile-a5/acceptance.md)和[阻塞与复验条件](../docs/design/mobile-a5/audit-ledger.md)。A5 237/237、Android JVM 60/60、类型检查通过。三条公开读取仍为 0/3 有内容，两个公开域名在当前 Android 网络均解析到被拒绝地址段。无应用的系统设置也复现旋转崩溃，隔离 LAN 宿主别名不可达。保留公网内容、旋转、LAN 配对、外屏重排和真机复验，不降低门禁。W6 延续已批准的七权限基线。以下为历史进度。

- **W5 续验，未进 W6。** 折叠姿态下收藏页保持，窗口尺寸未变。桌面 v23 ↔ Android 文件往返、.gnxfer 导入与重放、手机 Monkey 120/120 已验。公开三项各一次原生 GET，0/3 可确认新内容，状态未知，不重复取样。旋转仍受模拟器图形崩溃阻塞，LAN 仍有 IPv4/IPv6 默认路由，未启动桌面配对。续接先核[设备台账](../docs/design/mobile-a5/audit-ledger.md)与[验收记录](../docs/design/mobile-a5/acceptance.md)，保持路由隔离，真机未测。未动产品、桌面或发布。

- **W5 视觉已验；互通与其他设备事项继续，未进 W6。** 本地 23b252c 的真实 Android 17 模拟手机和平板共 40 个纸面／语言组合、80 张原图全部核验；暖炭系统栏由修前 1.10:1 到两形态均为 18.59:1，前三张旧图的导入提示也已自然消失。已从新应用进程恢复合成设置、实际拒绝通知后仍可用收件箱。折叠接续、文件双向回导、真实公开请求、局域网与压力各保留自己的证据/限制，不和这批截图混算；未签正式包、未发布、未动桌面。见 [W5 台账](../docs/design/mobile-a5/audit-ledger.md)。

- **W5 修前发现：暖炭纸面上的 Android 状态栏字太淡（W5-UI-01，修前留证）。** 在 Android 17 手机真截图里，暖炭纸面正文是深色，但系统栏仍是浅底白字。其余四纸面未出现；先保住既有四纸面，再用手机/平板原图验修复，不改权限或新增依赖。

- **W5 上一检查点：首启／持久化 P0 已关闭，手机视觉原图已收齐。** 同一 27c17de 调试包已从全新 Android 17 手机进入正常界面。在真实设置写入独立合成关键词、显式强停并确认旧进程消失后，新应用进程读取了原词；未重装、清库或退回内存。 手机 5 个纸面 × 4 语言、每组合隐私及三条合成收藏两页，40 张真实原像逐张验过；平板、折叠与其他设备用例分别签收。W5 尚在进行，无正式签名、发布或 W6。

- **W5 首次修后（历史）：** 已用一次最小改动让生产 SQLite 正确接收设置 WAL 时返回的结果（27c17de）；同版全新断网手机已能进入导航／设置，真实写入合成关键词。随后模拟系统在任务缩略图阶段异常退出，尚未证实该轮强停后重读；模拟器和产品问题分别登记。其余 W5 验证继续，未开始 W6、未对外发布。

- **W5-STORE-01 首次发现时（历史）**：正式测试源码 6ec3e5f 的 APK 在全新 Android 17 手机打开后，连续六次看到本地存储错误页和重试按钮，没有导航。页面、桥接、已打包入口确实就绪。先查正常 SQLite 初始化／必需数据读取，再用同样的干净手机及既有数据恢复场景验证；不通过便不称可发布。此项不等于模拟器截图另一个环境问题。

- **W5 临时夹具保护（不改产品）**：实际 Android 文件/配对交接前，发现普通 D 盘证据目录继承的 Windows ACL 无法证明一次性合成材料只对本用户可读。暂停使用旧测试材料，只在本轮新建专用子目录原子设置和核实当前用户/SYSTEM 权限后再生成；不动既有父目录、正式凭据、系统设置或桌面。其他设备验证不受影响。

- **W5 初期历史：已在 Android 17 手机与平板跑通各 5 项原生基础测试，正在定位首启与截图。** 基础测试只证明真实安装、非空本地网页、七权限、八插件及固定系统入口，不能证明读者能进设置。手机通知试验尚未到授权弹窗，平板视觉首次在 Android 系统层中断；图形读回报错在未装 App 的干净手机模拟器也能观测到。两条问题分开查。隔离主机真实互通已验，手机实做跨端与小样本联网不拿夹具充数。未开 W6、未改桌面或对外发布。

- **W5 首个设备／主机互通检查点（未收口）**：已安装官方模拟器与 API 37 x86_64 镜像，手机、平板和折叠屏三个测试 AVD 均已创建；首台手机在独立 ADB 会话完成开机与离线前置。隔离主机的双端备份、配对处理和 TLS 回环 WebDAV 已验。还不能据此称 APK 已通过设备验收、手机访问过外网或完成视觉矩阵；下一步按下述 W5 设备用例测试。

- **W5 起点（历史）：启动模拟器与互通验证。** W4 产品 fb4bf59、验收 09cdf87 已向用户汇报。W5 仅在移动工作树/隔离临时目录操作；不使用已连接的用户设备、真实账户、用户剪贴板或正式签名。不改桌面 main。设备、截图、同步/配对、只读探针在本波开始时均为 NOT_RUN，只有取得对应实测证据才更新。

- **W4 关闭时：设置收尾已完成（4/4）。** 产品提交 fb4bf59。完整浏览器 17/17，组合回归 213/213，本地未签名 APK/AAB 已重建；尚未开始 W5 设备运行，也未发布。桌面 main 仍为用户确认的 c17fed5，用户已有改动未动、未提前合并。下一步单独开 W5 模拟器与互通验证。

- **W3 原生行为选择（已确认）**：用户同意“地址无法核实时拒绝，不改直连”。仅对实际经共用原生读取路径的请求（含 WebDAV）按每个目标的系统代理结果判断；不静默直连，不影响独立 LAN 通道，不把透明 VPN 当作显式代理。落账 2884832 后，已以最终 2cc4766 验收；当时 W4 尚未开始。

- **W3 §4 · PSL 单文件例外（2026-12-19）**：用户选择“只允许原样附带这份 MPL 数据”。仅限已核验的官方 OkHttp Android 5.5.1 AAR 内原样 PublicSuffixDatabase.list（132,737 B，SHA-256 c75ab827afd7ffff59a51b14729c25dbfc3b45237eb40ccf02bec7b7d44304a4）；随包保留 MPL-2.0 原文、精确对应且可取得的源码／数据来源及归属，验最终 APK、AAB 里的实际字节。OkHttp 代码仍按 Apache-2.0；不扩大其他许可、防火墙、桌面/npm 或权限，不发布。

- **W3 §4 用户决定（2026-12-19）**：允许 Android 引入一项直接依赖 OkHttp 及其必需的传递依赖，以支持 WebDAV 的 MKCOL/PROPFIND 和原生受控 HTTP 传输。只限 Android；不改桌面、npm 或七项权限，不降低 TLS／地址与重定向策略、凭证范围、响应大小与取消门禁。择定版本前查官方维护、已知安全公告与许可；依赖/许可清单和未签名产物均须复核。W3 字段不代表 W5 设备验证通过。

- **W3 关闭时状态（历史）**：Mobile Stage A5 **W3 已完成**，W2 记录的 P0 四项、P1 十六项、P2 十九项均已在本地 `mobile` 逐簇修复并验收（39/39）；P3 四项只登记。W3 结果已向用户汇报；上述为 W3 结束时记录；未把 W5 设备结果算作已过。桌面 `main` 仍为 `c17fed5`，未推送、签名或发布。
- **W3 复工起点（历史）**：暂停时仅 B03、B04 已通过并提交，B01/B02 和其余原稿重新验收；最新数字以下一行为准。
- **W3 逐项验收**：截至本地 `2cc4766`，W3 已逐项提交 **39/39**（P0 4/4、P1 16/16、P2 19/19）；全部 P0/P1/P2 已有代码和 W3 修前/修后收据。P3 四项只登记，未改。W4、W5 设备与 W6 最终发行门禁未开始。
- **W2 用户决定**：只批准 ACCESS_LOCAL_NETWORK 作为第七项，只限明确发起的 LAN 配对或私有 WebDAV 连接，不启动/后台弹权限、不绕系统限制，拒绝要如实提示。W2 未改清单；用户也已批准 S15：仅有可证明的较晚主动重建可覆盖较旧墓碑，陈旧导入或顺序/意图未知仍按原保护处理，不改数据格式/schema。其余 §4 条件不变。
- **输入**：`mobile` A4 收官 `513b2ce`，`main` 使用用户确认的 `c17fed5`，两端公共祖先 `dd19aa2`；保留原计划 `91f514f` 的独立本地备份。
- **波次**：W0 基线与账本 → W1 合并及语义复核 → W2 缺陷账本 → W3 修复 → W4 四个设置页入口 → W5 模拟器与互通 → W6 双端完整验收与交接 → W7 合入本地 main。每波先落账，遇停止条件先问。
- **打开这里接手**：[简报](../docs/design/mobile-a5/brief.md) · [交接](../docs/design/mobile-a5/spec-handoff.md) · [波次与门禁](../docs/design/mobile-a5/implementation-plan.md) · [验收台账](../docs/design/mobile-a5/acceptance.md)
- **发布状态**：仍严格零发布。A4 的设备 NOT_RUN 不会因本次开账而消失。

## 桌面 Stage R25 历史进度（并入基线）


- **起点与计划**：`ae3d08a`（R24 收官）；[原始实施计划](../docs/design/r25/implementation-plan.md)逐字节锁定于 `98f3b08`。发布版本不变，仍为 `0.1.1` 开发态。
- **现行范围**：按[用户确认的分轨决策](../docs/adr/r25-windows-stability-scope.md)，R25 稳定版保留 Windows 壳层、通知、恢复、演练和 Electron 45.8.2；生产跨语逻辑恢复 R24。W5 研究、冻结证据与未达标结果均保留，不重跑原留出集。
- **冻结契约**：SQLite schema 23、Backup v4（兼容 v1–v4）、MCP 51 Tools / 9 Resources / 7 Prompts、SettingsV1 向后兼容。移动端、光学组件、R17/R24 语料与 R14–R23 红线均不改。严禁 push / tag / Release；未跟踪社交预览文件保持原样。
- **基线实测**：typecheck 0 错误；1006 单测通过、22 跳过；R24 单测 80 通过、1 跳过；R24 质量门禁 4 通过；核心行数 main 312/350，红线守恒通过；R16–R24 共 57 个顶层包文件固定 SHA-256。日后请用[验收账本](../docs/design/r25/acceptance.md)区分新实测与 R24 历史。
- **继承的欠项**：R24 跨语 holdout 为 P 0.9000 / R 0.3000，未达当期精度目标；实物睡眠、断网、两小时长跑尚未执行。R24 的 86 分 React Doctor、真实 GitHub 探针波动及桌面记录详见 [R24 验收](../docs/design/r24/acceptance.md)，不是 R25 通过凭据。

以下 W1–W4 的“待 W7”是各波交付时的记录。核对本地候选请读[验收账本](../docs/design/r25/acceptance.md)的「W7 · Windows 稳定版实测」和「尚未核验与使用边界」，不要把前部待验表当作最终结果，也不要用隔离实测代替人工检查。

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 原计划、交接与 ADR、冻结账本与基线 | 已完成。原全套有耗时波动；2 worker 同套 1006 通过 / 22 跳过，断言不变 |
| W1 | dev、解包、便携、安装的窗口身份与快捷方式安全隔离 | 已提交 fcd9d31；三形态 HWND 实测待 W7 |
| W2 | 四类系统通知统一 3 秒退场、去重合并与策略校验 | 已提交 ddd62f2；用户目视核验单列 |
| W3 | 安全重启、唤醒销毁判定、存储恢复与二次打开 | 已提交 8f51130；隔离恢复实窗待 W7 |
| W4 | 真机演练工具、长跑与故障诊断 | 已提交 8c8a989；完整三分钟冒烟待 W7 |
| W5 | 独立双语新闻对与跨语精度研究 | 实验 4e8a9f1 与一次性证据已封存；原 R25 审计对本次稳定版生产验收为 NOT_APPLICABLE，非通过 |
| W6 | Electron 45.8.x、审计、CI 与文档 | 已安装并锁定 45.8.2；生产依赖 0 漏洞，许可证 unknown=0；CI 未触发，仓库供应链配置未放宽 |
| W7 | R24 逻辑上的 Windows 稳定版及隔离包 | `ebd2cb9` 生成并验明 `release/r25` 本地候选；原 R6 保留外网超时警告，核心入口拆开复核；其余串行实窗已通过。React Doctor 外部评分及实际硬件/安装操作 NOT_RUN；详见验收。 |

W6 在发布冷却期内经批准对这一版本使用临时本机例外；项目配置按原字节恢复，未将例外纳入版本控制。未过冷却期时，默认策略仍会拦截全新安装。

每波先 typecheck 和对应 Vitest，再以指定身份在本地 main 提交；不并发真实窗口。恢复测试必须隔离临时 userData，不碰真实库、不提权。遇硬停情形记命令、证据和建议，不能假装已完成。

## Mobile Stage A4 历史进度（已收口）

- **当前阶段**：**Mobile Stage A4（A3 清债闭环 × 业务深水扩张 × 性能瘦身与生产候选版）全部收口**（基于 Mobile Stage A3 收官 `216b45a`；`v0.1.1` 开发态；桌面端 R1–R22 零退化；`mobile` 分支严格零发布）
- **基线提交**：Mobile Stage A3 收官 `216b45a`（桌面 R22 SQLite v21 零破坏；移动端 SQLite schema v3；Android 4 权限 / 5 插件）
- **Mobile Stage A4 波次进度**：
  - [x] Wave W0（3 篇设计文档 `docs/design/mobile-a4/{brief,spec-handoff,implementation-plan}.md` + 3 篇 ADR（智能频道/规则与后台同步、局域网直传与迁移加密、性能/原生体验与验收）+ `package.json` 新增 `verify:mobile:a4` / `build:mobile:release`（`dependencies` 0 改动）+ `AGENTS.md` 目录索引与 `plans/CURRENT.md` 更新，提交 `428f552`）
  - [x] Wave W1（A3 实锤 Bug 清零 + 12 项未接线引擎闭环，提交 `6df6215`）：3:4 图卡二进制 PNG 修复与选题单多页预览/引用/导出/删除/排序/批注闭环；新增 `MobileConfirmSheet` 与 `MobileAddToDossierSheet`；Android 媒体服务毫秒单位、`ACTION_AUDIO_BECOMING_NOISY`、`seekTo` 回传与 `AUDIOFOCUS_GAIN`；快捷方式改原子 `PENDING_ACTION`；阅读器字族/行距真实生效与查找/目录/上下篇/沉浸隐藏/BYOK 精译/入单/金句图卡 7 项微工具；热点传闻过滤与全站搜索重构（四语词典、精确范围、8 条历史）；FreshRSS/Miniflux outbox 双向回推、生态卡账号/嗅探订阅与新增 `MobileFeedFoldersCard` / `MobileWatchesSheet`；Copilot 会话持久化/中止/引用跳转；WebDAV 自动同步与 412 恢复；BYOK 连通性测试/清钥/预算；存储体检四语可读；清除裸外链与 `front-page-diff-service` 循环告警
  - [x] Wave W2（纯 TS 共享核心扩张 + 移动端存储 schema v3 → v4，提交 `b8f4dd9`）：新增 `src/core/smart-channel-and-rules-pure.ts` 与 `src/core/lan-transfer-protocol-pure.ts`（配对 URI 严格校验、`.gnxfer` PBKDF2-SHA256 + AES-256-GCM 迁移包、零依赖 QR SVG）；三驱动同步新增 `smart_channels` / `local_automation_rules` / `rule_match_logs` / `audio_play_queue` / `offline_image_cache` / `lan_transfer_runs`，兼容 v1–v3 无损迁移并补 A4 带默认值设置字段与新增墓碑类型；`getStorageStats` / `cleanupStorageByCategory` 与 `retention.ts` 扩展离线图片保护
  - [x] Wave W3（A4 移动业务引擎 + 桌面局域网直传模块，提交 `57bda5b`）：新增 `smart-channel-service` / `automation-rules-service` / `offline-image-cache-service`（HTTPS、魔数/MIME、单图 ≤3 MB、80 MB LRU、pinned 保护）/ `audio-queue-service`（连播与睡眠定时）/ `lan-transfer-client-service` / `widget-snapshot-service`，扩展 `sync-service` / `webdav-sync-service` / `interop-service`；桌面新增 `electron/backend/lan-transfer-server.ts`（纯 `node:crypto` ECDSA P-256 自签 TLS、私有网段绑定、一次性配对与 `.gnxfer`）与 `electron/ipc/lan-transfer-ipc.ts` + `LanMobileTransferCard`（`electron/main.ts` 0 diff）
  - [x] Wave W4（Android 6 权限原生层，提交 `79c36fd`）：`BackgroundSyncConfigCodec` / `GlassNewsBgSyncJobService`（API 26+ `JobScheduler`，Persisted、Wi-Fi 可选、低电保护、纯 Java HTTPS/XML 解析与单条合批摘要）/ `GlassNewsBgSyncPlugin`；`LanPinningVerifier`（仅私有网段、指纹字节级精确 Pinning、拒绝 3xx）/ `GlassNewsLanTransferPlugin`；`WidgetSnapshotCodec` / `GlassNewsFrontPageWidgetProvider` / `GlassNewsWidgetPlugin` 与 4×2 小组件布局；`MainActivity` 注册 8 插件并适配预测性返回与 Edge-to-Edge/IME Insets；清单精确 6 权限、`versionCode 102`、R8 保活、四语 strings 与 JUnit 新增/扩充；新增 TS 桥接 `bg-sync-bridge` / `lan-transfer-bridge` / `widget-bridge`
  - [x] Wave W5（四语 `mobile-a4.ts` + 全量新 UI + 手势/引导/双栏独立滚动，提交 `8de9c0e`）：四语词典键集 100% 等价；新增 `MobileSmartChannelsView` / `MobileRulesView` / `MobileLanTransferSheet` / `MobileAudioQueueSheet` / `MobileOnboardingModal` / `SwipeableMobileRow` / `MobilePinchLightbox` / `MobileBackgroundSyncCard` / `MobileA4PrefsCard`；平板 ≥768px 左右两栏独立滚动、手机推入子路由保活 Tab 根组件；`bootstrap-platform` 同步主题色与状态栏图标深浅；设置页接入后台摘要/局域网/图片配额/滑动手势开关
  - [x] Wave W6（冷启瘦身 / 字体裁剪 / React Doctor ≥ 90 / CSP / Release 流水线）：`mobile-i18n-loader` 首屏仅打入 `zh-CN`、其余三语动态 `import()` chunk；`MobileMainRouter` 全二级视图 `React.lazy` + `Suspense`；`vite.mobile.config.ts` `manualChunks` 拆分供应商/词典；首屏主 chunk **498.93 KB ≤ 800 KB**；字体切换为 8 个 latin `.woff2`（0 `.woff`）；`mobile/index.html` 严格 CSP（禁 `unsafe-eval`、`object-src 'none'`、`connect-src 'self'`，dev 仅由插件放宽本地测试/WS 源）；拆瘦 `MobileApp` 229 行 / `MobileHotTab` 210 行 / `MobileTopicDetailView` 297 行 / `MobileLibraryTab` 280 行 + `useMobileHotFeed`/`useMobileScrollMemory`/分页与 `React.memo` 子组件；全站弹层改为原生 `<dialog>`、无障碍/性能/缺陷告警清零，React Doctor **0 errors / 0 security / 0 accessibility，Score 91/100**（冻结 `src/components/liquid-glass/` 零 diff 并由 `doctor.config.ts` 显式排除其既有诊断）；新增 `scripts/build-android-release.ps1`（实跑 R8 APK 10,276,314 B + AAB 7,354,371 B，合并清单与 aapt2 双重精确 6 权限、隐私标志与 SHA-256 输出、`mapping.txt` 归档）；`build-android-debug.ps1` 与 `.github/workflows/android-debug.yml` 同步 6 权限/Release 门禁；门禁：`typecheck` PASS、`verify:mobile:a1/a2/a3` 23/26/35 全绿、`verify:i18n` PASS、`verify:skill-sync` PASS、`test:e2e:mobile` 5/5、全仓 Vitest 938 项通过 / 20 项既有跳过（提交 `380a5e0`）
  - [x] Wave W7（单测 / E2E / androidTest / 设备脚本 / 自审）：8 份 `tests/mobile-a4-*.test.ts`（36 tests：A3 缺陷闭环与 12 项接线、智能频道与本地规则、局域网直传与 `.gnxfer` 迁移、SQLite v4 与离线图片 LRU、播客/TTS 连播与睡眠定时、Android 6 权限与小组件、产物体积/CSP/四语与红线、桌面局域网 HTTPS 服务真机回环）全部挂入 `verify:mobile:a4`；`e2e/mobile-a4.spec.ts`（手机 390×844 + 平板 820×1180 × 5 纸面 × 4 语言矩阵、引导、智能频道、规则、阅读器微工具、入单、连播队列与睡眠定时、搜索范围、局域网迁移、Tab 保活与双栏独立滚动），`playwright.mobile.config.ts` 纳入 `mobile-a4.spec.ts`；`android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileSmokeTest.java`（3 项 Espresso 冒烟：WebView 冷启 + 8 插件、精确 6 权限、快捷方式/小组件/JobService 资源）并移除模板 `ExampleInstrumentedTest.java`；新增 `scripts/verify-android-device.ps1`（D 盘工具链只读探测、`-TryHeadlessAvd` 无头 AVD 尝试、`connectedDebugAndroidTest` 结果 XML 核验，无法运行时如实输出 `NOT_RUN` 并以退出码 2 退出）；门禁：`typecheck` PASS、`verify:mobile:a4` 36/36、`verify:mobile:a1/a2/a3` 23/26/35 全绿、`verify:i18n` PASS、`test:e2e:mobile` 7/7（A1–A4）、`mobile:sync` 产物扫描 0 禁用导入/主入口 498,935 B ≤ 800 KB/0 `.woff` + 8 latin `.woff2`、全仓 Vitest 142 文件 974 通过 / 20 跳过、`build-android-debug.ps1 -RunTests` PASS（JUnit 31/31，合并清单与 aapt2 精确 6 权限）、`gradlew assembleDebugAndroidTest` BUILD SUCCESSFUL、设备真机/模拟器冒烟 **NOT_RUN**（本机 D 盘无 `emulator` 包与 AVD/系统镜像，脚本如实退出 2）；自审：`MobileApp.tsx` 229/350、`MobileReaderView.tsx` 321/450、`electron/main.ts` 347 行 0 diff、`src/components/liquid-glass/` 0 diff、W7 未改动 `src/mobile/`、`plans/` 顶层仅 2 份文件、0 `dangerouslySetInnerHTML` / 0 `window.confirm` / 0 裸 `target="_blank"` / 0 `@/data/mock` / 0 `data-glass-host` / 0 硬编码 hex、`package.json` 仅新增脚本未改依赖（提交 `617630a`）
  - [x] Wave W8（全量门禁 + Android Debug/Release/androidTest 构建 + AVD 尝试 + 验收记录，本记录所在提交）：串行实测 22 项，原始日志留存 `artifacts/mobile-a4/logs/`。`verify:mobile:a1/a2/a3/a4` 23/26/35/36 全绿；`mobile:sync` 产物 32 个 JS、禁用导入与 `node:` 协议 0、首屏主入口 498,935 B ≤ 800 KB、`.woff` 0 / `.woff2` 8；`test:e2e:mobile` 7/7（43.1 秒）；`typecheck` PASS；`verify:i18n` PASS（391 文件 0 告警）；`verify:skill-sync` PASS（46/8/6）；React Doctor **91/100**（0 errors / 0 security / 0 accessibility，103 可维护性警告）；`verify:r17/r18/r20/r21/r22` 33/19/31+1跳/32+1跳/70+1跳；全仓 Vitest 142 文件 974 通过 / 20 跳过；`build` PASS；静态红线全 0（`MobileApp` 229/350、`MobileReaderView` 321/450、`main.ts` 347 行 0 diff、`liquid-glass` 0 diff、`plans/` 2 份、无新增依赖）；`build-android-debug.ps1 -RunTests` PASS（JUnit 7 套件 38/38，含 W4 新增/扩充编解码与 Pin 测试；合并清单与 aapt2 精确 6 权限）；`build-android-release.ps1` PASS（Release APK 10,276,314 B / AAB 7,354,371 B / `mapping.txt` 12,542,346 B，均输出 SHA-256 并归档 `artifacts/mobile-a4/release/`，精确 6 权限与体积预算通过）；`gradlew assembleDebugAndroidTest` PASS（androidTest APK 600,439 B）；`verify-android-device.ps1 -TryHeadlessAvd` **NOT_RUN**（退出码 2：无在线 adb 设备、D 盘 SDK 无 `emulator` 包、无 AVD，未计通过）。瘦身对比：首屏 JS 2,115,850 → 498,935 B（−76.4%），字体 80 `.woff2` + 40 `.woff` → 8 `.woff2` + 0 `.woff`，Release APK 11,267,914 → 10,276,314 B（−8.80%），Debug APK 16,256,084 → 16,292,699 B（+0.23%），AAB 本轮新增。验收留证：[docs/design/mobile-a4/acceptance.md](../docs/design/mobile-a4/acceptance.md)
- **当前数据库版本**：桌面端 SQLite **v21**（零破坏）；移动端 SQLite / IndexedDB **schema v4**（A4 W2 幂等升级）
- **Mobile Stage A4 验收留证**：[docs/design/mobile-a4/acceptance.md](../docs/design/mobile-a4/acceptance.md)
- **Mobile Stage A3 验收留证**：[docs/design/mobile-a3/acceptance.md](../docs/design/mobile-a3/acceptance.md)
- **Mobile Stage A2 验收留证**：[docs/design/mobile-a2/acceptance.md](../docs/design/mobile-a2/acceptance.md)
- **Mobile Stage A1 验收留证**：[docs/design/mobile-a1/acceptance.md](../docs/design/mobile-a1/acceptance.md)
- **桌面端基线验收**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)
- **发布状态**：仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。

## Mobile Stage A3 波次进度（自动化验收完成）

- [x] Wave W1（抽离 8 个纯 TS 共享核心至 `src/core/`：`report-diff-pure` / `rumor-pure` / `feed-sync-protocols-pure` / `feed-discovery-pure` / `web-watch-pure` / `search-watch-pure` / `byok-provider-pure` / `briefing-stats-pure`；桌面 `electron/backend/` 相应模块改为薄壳复用。门禁：`core-portability` 3/3、`typecheck` PASS、`verify:r17/r18/r20/r21/r22` 全绿零退化、`build` PASS；`electron/main.ts` 0 diff（314 行）、`src/components/liquid-glass/` 与 `src/mobile/` 0 diff）
- [x] Wave W0（3 篇设计文档 `docs/design/mobile-a3/{brief,spec-handoff,implementation-plan}.md` + 2 篇 ADR（BYOK/选题单与情报、生态/平板/Android 生产）+ `package.json` 新增 `verify:mobile:a3` + `AGENTS.md` 目录索引与 `plans/CURRENT.md` 更新，已完成）
- [x] Wave W2（移动端存储幂等升级 **Schema v2 → v3**：三驱动同步新增 13 张表（`report_revisions` / `source_rank_history` / `topic_rumor_state` / `topic_dossiers` / `dossier_items` / `feed_sync_accounts` / `feed_sync_item_map` / `feed_sync_outbox` / `web_watch_sources` / `search_watch_feeds` / `copilot_sessions` / `copilot_messages` / `weekly_reviews`），启动 `copilot_messages` 残留 `running`→`aborted` 自愈，新增 `getStorageStats` / `cleanupStorageByCategory` / `runIntegrityCheck` / `vacuum` 存储体检 API，`retention.ts` 保护选题单引用素材；`vault-bridge` 白名单扩展至 4 前缀 + `byokApiKeyVaultKey` / `feedSyncSecretVaultKey`；`http-bridge` 新增 `createMobileByokFetch` / `createMobileFeedSyncFetchImpl`（https-only、拒绝 loopback 与 3xx）；新增 `media-service-bridge.ts` / `app-shortcut-bridge.ts`）
- [x] Wave W3（移动端业务引擎：`front-page-diff-service` / `rumor-desk-service` / `dossier-service` / `feed-sync-service` / `watches-and-discovery-service` / `ai-assistant-service` / `briefing-and-stats-service` / `storage-maintenance-service`；升级 `webdav-sync-service`（`dossier` / `dossier_item` / `web_watch` / `search_watch` 原生双向合并、`dossier_draft` 唯一透传、412 冲突恢复与自动同步守卫）、`interop-service`（Backup v4 `data.dossiers` / `data.r20` / `data.r21` 脱敏扩展）、`sync-service`（派生 R17/R18 + 生态同步钩子）、`audio-controller`（媒体服务桥接）。门禁：`typecheck` PASS、`verify:mobile:a1` 23/23、`verify:mobile:a2` 26/26、A3 端到端冒烟 PASS）
- [x] Wave W4（Android 原生与工程加固：`VaultCryptoCodec` 4 前缀白名单（`webdav-sync-secret` / `sync-passphrase` / `byok-api-key` / `feed-sync-secret`，与 `vault-bridge.ts` 完全一致）、新增 `MediaPlaybackStateCodec` + `GlassNewsMediaService`（原生 `MediaSession` + `Notification.MediaStyle` + `FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK`，`START_NOT_STICKY` 绝不常驻）+ `GlassNewsMediaPlugin`、`ShortcutActionParser` + `GlassNewsAppShortcutsPlugin` + `res/xml/shortcuts.xml`（4 快捷方式零权限）、`MainActivity` 注册 5 插件并分发快捷方式 Intent、`AndroidManifest.xml` 严守 4 权限（`INTERNET` / `ACCESS_NETWORK_STATE` / `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_MEDIA_PLAYBACK`）并注册 MediaService、`build.gradle` `versionCode 101` / `versionName "0.1.1"` + 无密钥 Release 签名脚手架（gitignored `keystore.properties` 或 `GLASSNEWS_*` 环境变量）、`proguard-rules.pro` R8 保活、删除 `ExampleUnitTest.java` 并补齐 `MediaPlaybackStateCodecTest` / `ShortcutActionParserTest` / `VaultCryptoCodecTest` 4 前缀、四语 `values{,-zh-rCN,-ja,-ko}/strings.xml` 媒体与快捷方式标签、`.github/workflows/android-debug.yml` 升级 A3 门禁 + R8 Release 校验 + 4 权限核验；A2 静态护栏测试同步演进至 4 权限/5 插件基线。门禁：`typecheck` PASS、`verify:mobile:a1` 23/23、`verify:mobile:a2` 26/26；真实 Gradle JUnit/APK/R8 构建留待 W7 D 盘工具链实测）
- [x] Wave W5（四语 `mobile-a3.ts` 词典（zh-CN/en-US/ja-JP/ko-KR 键集 100% 等价）全量接入；`MobileAdaptiveShell` 平板/折叠屏 ≥768px 35%/65% 双栏；`MobileApp` 路由扩展 `rumor-desk`/`copilot`/`dossier`/`briefing`/`search` + 零权限快捷方式消费；新视图 `MobileRumorDeskView`（6 领域×5 态+双向原句+本地覆写）·`MobileCopilotView`（零配置本地证据+BYOK）·`MobileDossierView`（自检/引用/3:4 图卡 FileProvider 分享/风险横幅）·`MobileBriefingView`（晨报/周报/统计+高噪源停用）·`MobileSearchView`（历史8+范围筛选）；`MobileHotFrontPage` R17 头版（≤3 要闻+≤2 变化+微标+覆盖状态）、`MobileHotTab` 观察室入口+传闻隐藏；`MobileTopicDetailView` 入单+差异块+研判卡；`MobileCommentsPanel` AI 观点提炼；`MobileSettingsTab` 新增 `MobileByokCard`（Key 仅入硬件保险箱）+`MobileStorageHealthCard`（分类清理/integrity/VACUUM）；`MobileChannelsTab` 新增 `MobileEcosystemCard`（FreshRSS/Miniflux+RSS 嗅探）；`MobileReaderView` 拆出 `MobileReaderToolsBar`/`MobileReaderHeader`/`MobileReaderLoginWall`（AI 摘要+字族/行距+阅读时长，448 行≤450）。门禁：`typecheck` PASS、`verify:mobile:a1` 23/23、`verify:mobile:a2` 26/26、`verify:i18n` PASS（352 文件 0 硬编码中文；引擎层按 `src/core/` 同策略豁免 AI prompt/内部诊断）、`verify:skill-sync` PASS、`build:mobile` PASS、`MobileApp.tsx` 319 行 / `MobileReaderView.tsx` 448 行 / `electron/main.ts` 314 行 0 diff / `liquid-glass` 0 diff）
- [x] Wave W6（7 份 `tests/mobile-a3-*.test.ts`（33 tests：core-front-page / storage-v3-maintenance / dossiers-cards / feed-sync-watches / byok-copilot / briefing-stats / native-vault-media-shortcuts）+ `e2e/mobile-a3.spec.ts`（390×844 手机与 820×1180 平板 × 5 纸面 × 4 语言矩阵，0 横向溢出 / 0 `data-glass-host` / 0 XSS / 0 console·page errors）；独立安全/互通/质量自审：0 `dangerouslySetInnerHTML`、0 可执行 `localStorage`（仅 3 处注释）、0 `liquid-glass`、0 裸 hex、`src/mobile` 零 diff、`plans/` 顶层 2 份。门禁：`verify:mobile:a3` 33/33、`typecheck` PASS、`test:e2e:mobile` mobile-a3 PASS、`verify:i18n` PASS（352 文件 0 硬编码中文）
- [x] Wave W7（[验收记录](../docs/design/mobile-a3/acceptance.md)）。A1/A2/A3 单测 23/26/35 项通过，移动端 E2E 5/5，React Doctor 85/100，全仓 938 项通过、20 项跳过。Android JUnit 18/18，Debug 签名有效、未签名 Release R8 成功，两份 APK 均只申请约定的 4 项权限。模块引用扫描无 Node 依赖，字面子串差异及真机 NOT_RUN 见验收记录。

## 独立开发工具工作

以 200bfd4 为前测基线。见 tooling/agents/README.md，证据在 artifacts/agent-tooling/。不计入 R26 产品波次，不改既有门槛。
