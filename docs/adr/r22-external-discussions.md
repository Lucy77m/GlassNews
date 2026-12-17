# ADR R22-02 · 合规三层外部真实网友评论与可选 AI 观点提炼

- 状态：已采纳（Stage R22）
- 日期：2026-12-18

## 背景

用户在精读文章与话题时希望看到「真实网友在讨论什么」，但大量平台存在登录墙、反爬签名与隐私风险；GlassNews 的红线要求 Zero-AI First、零登录墙绕过、不读取原貌网页分区 Cookie、不后台静默批量抓取，并严格防止 XSS / SSRF 与把 AI 输出伪装为真实发言。

## 决策

1. **三层覆盖架构**
   - **L1 12 路公开免登录只读评论**：国内直连 6 路（V2EX、少数派 SSPai、掘金 Juejin、澎湃新闻 ThePaper、懂球帝 Dongqiudi、B站热门 Bilibili）；全球与标准 6 路（Hacker News Algolia、Lobsters、DEV.to、Lemmy、GitHub Issues 公开 REST、标准 RSS 2.0 `<wfw:commentRss>`）。
   - **L2 同事件跨平台热议聚合**：话题包含多个来源时聚合簇内全部支持公开评论的兄弟来源评论并明确标注平台；提供按需「检索全网公开讨论（HN）」Algolia URL 反查（规范化去追踪参数 URL）。
   - **L3 诚实空态与登录墙防火墙**：微博/知乎/抖音/小红书/X/Reddit 等返回 `noticeCode: 'login_wall'` 与「该平台评论需登录后查看 · GlassNews 不绕过登录墙」+ 原貌网页/外部浏览器按钮；无原生评论的新闻站优先展示 L2 兄弟社区热议，否则给出诚实空态与 HN 检索入口。
2. **100% 按需触发与缓存限流**
   - 未展开前 0 网络请求；用户点击「展开真实热议」/ 按 `C` / 手动刷新才调用；
   - SQLite v21 `external_comment_cache`（`cache_key` 主键、`scope_kind`=`article`/`topic`、`payload_json`、`comment_count`、`fetched_at`、`expires_at`）：默认 TTL 20 分钟、LRU 上限 1,500 条；缓存属可再生公网数据，**绝不写入 Backup v4**；
   - 单域 800ms 间隔限流 + 同 key 在途请求 singleflight 去重。
3. **B站风控与凭据边界**
   - Bilibili 遇非 0 风控码（如 `-401` / `-352`）立即诚实降级为 `rate_limited_or_login_required`，**严禁 WBI 签名破解或携带 Cookie**；
   - GitHub Issues 评论可选用用户既有 `github-pat` 提升匿名配额，绝不在输出、日志、缓存或界面泄露 PAT；其他 Provider 不使用任何账号凭据；
   - 严禁读取 `persist:reader-web` 分区 Cookie。
4. **XSS / SSRF 硬护栏**
   - 外部评论文本 100% 经 `stripHtmlToPlainText()` 纯文本净化（剥离 `<script>` / `<style>` / `<iframe>` / 事件属性等），仅以 React 文本节点渲染，**严禁 `dangerouslySetInnerHTML`**；
   - 长度上限：单条 ≤ 2000 字符、单线程 ≤ 120 条、嵌套 ≤ 3 层；外链仅允许 `http:` / `https:` 公网；
   - 全部评论请求与 `<wfw:commentRss>` 走公网 SSRF 护栏：硬拒回环/私网/云元数据（`169.254.169.254` / `0.0.0.0` / `fe80::`）与 `file:` / `javascript:` / `data:`，`redirect: 'manual'` ≤ 3 跳，单响应 ≤ 1.5 MB，≤ 8s。
5. **元数据补全**
   - `feed-parser.ts` 提取标准 `<wfw:commentRss>`（与 `<comments>`）并过 SSRF 校验后落库 `sources.comment_rss_url`；
   - `dongqiudi.ts` 补写 `externalId`；`topic-store.ts` / `source-utils.ts` 透传 `comment_rss_url` 与 `external_item_id`（可选字段，完全向后兼容）。
6. **UI 与可选 AI 观点提炼**
   - `src/components/comments/{ExternalCommentsPanel,CommentThreadItem,CommentSynthesisBar}.tsx` 挂载于 `ArticleReaderPane` 正文底部与 `PulseView` 话题详情页（`ArticleReaderPane.tsx` 稳守 ≤ 500 行）；
   - 常驻中性声明「外部真实网友公开评论 · 均来自第三方原站公开接口，不代表本应用立场」；平台筛选、热评/最新排序、≤3 层嵌套折叠、免 Key 免费直译（复用既有免费直译通路）、一键摘录至 R19 选题单（带作者与原评论链接）；
   - `comment-synthesis.ts`：仅用户已配置 BYOK/Ollama 且手动点击时可用；硬 Token 预算 `commentSynthesisTokenBudget`（默认 `4000`）；支持 `AbortSignal`；输入仅为已拉取真实评论并分配 `[C1]..[Cn]`，输出每条结论强制 `[Ck]` 白名单校验（过滤幻觉编号），显式标注「基于 N 条外部真实公开评论提炼 · 非模拟推演」，与 `SwarmView` 的「模拟推演 · 非真实发言」彻底隔离；单测全程 Mock。
7. **IPC 与 MCP**
   - `electron/ipc/r22-discussions-ipc.ts`：`r22:comments-fetch-article`、`r22:comments-fetch-topic`、`r22:comments-synthesize`、`r22:feed-groups-list`、`r22:feed-groups-assign`；`electron/main.ts` 0 行增长；
   - MCP 扩至 46 Tools / 8 Resources / 6 Prompts：只读 `get_article_comments`（默认读缓存，`allowLiveFetch` 默认 `false`）、`get_topic_discussions`、`browse_source_directory` 与 Resource `glassnews://source-directory`；出口经 `redaction.ts` 硬脱敏并同步 CLI / Agent Skill。

## 后果

- SQLite 增量至 v21（`external_comment_cache` + `sources` 两列），幂等兼容 v13–v20；Backup 保持 v4。
- 外部评论为纯按需、零 Key、零账号（GitHub 可选复用既有 PAT）能力；所有登录墙平台诚实降级，不破坏合规采集红线。
- 评论 AI 提炼严格退回可选增强层，仅使用真实已拉取评论并带白名单引用，不调用真实付费模型于任何自动化测试。
