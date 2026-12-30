# R42 分波计划

| 波次 | 范围 | 主要文件 |
| --- | --- | --- |
| W0 | 账本与改前截图 | `docs/`、`scripts/qa/r42-shots.mjs` |
| W1 | 纸面三层、折叠键、侧栏底栏、快速导入、命令面板、导出预览 | `papers.css`、`Sidebar`、`TopUtilityBar`、`QuickCaptureModal` |
| W2 | 精读页单顶栏、轻刊头、裸元素清零、关联报道 | `reader.css`、`SavedArticlePane`、`ArticleReader*` |
| W3 | GitHub 与 AI 研判台 | `channels.css`、`ai-desk.css`、`GitHub*`、`AnalysisUnavailable` |
| W4 | 关注与收藏、报摊、设置 | `watchlist.css`、`settings.css`、`TrackedTopicDetail`、`DossierRail` |
| W5 | 头版、专题、热力趋势、四语、宽屏 | `front-page.css`、`topic.css`、`heat.css`、`src/i18n/` |
| W6 | 全量回归、前后对照、账本封板 | 测试与文档 |

## 检查

- 每波：类型检查、设计变量、核心行数、相关单测、隔离窗口截图自看，然后本地提交。
- W6：四语、MCP Skill、红线、链接、巡检、全量单测、双构建、七份指定实窗串行、冻结目录对 `4668479` 0 差异、离线 Doctor。
- 旧测试只因布局或控件统一而失效时可以改，断言目标不得削弱，逐条登记在[验收记录](acceptance.md)。

截图：`node scripts/qa/r42-shots.mjs --batch=<目录> --variants=<纸面:语言:宽度> --page=<场景>`，存到本机 `artifacts/r42/`。
