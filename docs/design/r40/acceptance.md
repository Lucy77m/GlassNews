# R40 有颜色，有手感 · 验收表

状态：W1 完成，按授权自行看图。对应[实施计划](implementation-plan.md)。

这轮按用户要求从简：**主要靠看图，机器只守底线。** 没测的写 `NOT_RUN`，这不算没完成。

## 必须守住的底线

| 编号 | 要求 | 怎么查 | 结果 |
| --- | --- | --- | --- |
| 1 | 移动端、`src/core/`、`palette.ts`、`themes.css`、玻璃库、依赖没改 | `git diff --stat f5e27d4` 看一眼 | 待做 |
| 2 | 旧设置能打开。新配色重启后还在，换回旧配色正常 | 单测加手动一次 | 待做 |
| 3 | 保留清单里的功能都在 | 对着清单点一遍 | 待做 |
| 4 | 正文和说明文字对比度不低于 4.5 | 一条按色值算的单测，覆盖五套新配色 | 待做 |
| 5 | 同一屏真玻璃不超过 5 个 | 沿用现有 R38 检查 | 待做 |
| 6 | 1180 和 1440 宽没有横向滚动条 | 截图脚本顺带看 | 待做 |
| 7 | 键盘能到新加的按钮，搜索上下键和显示顺序一致 | 单测一条，手动一次 | 待做 |

## 用户看图

| 节点 | 看什么 | 结果 |
| --- | --- | --- |
| G1 | 三套配色的头版和报摊，设置里的色卡 | 待做 |
| G2 | 头版、专题、报摊、热力、趋势 | 待做 |
| G3 | 十套配色总览，四个主要页面改前改后 | 待做 |

## 收口跑一次

- `pnpm typecheck`
- `pnpm exec vitest run --maxWorkers=2`
- `pnpm build` 和 `pnpm build:mobile`
- `pnpm verify:i18n`
- `node scripts/check-design-tokens.mjs`、`check-core-line-limits.mjs`、`check-markdown-links.mjs`、`check-redline-coverage.mjs`
- 实窗只跑 `e2e/r39-*.spec.ts` 和 `e2e/r38-chrome-budget.spec.ts`，搜索改完加跑 `e2e/r36-library.spec.ts`

结果：待做。

## 本轮不要求

下面这些不跑，直接写 `NOT_RUN`：

- R7、R9、R10、R21 全套实窗，全部旧实窗用例。
- React Doctor、冷启动和绘制次数测量。
- 逐页按 Tab 计数，像素级门槛，字号种类统计。
- 五种宽度、十套配色、四种语言的全组合。
- 150% 缩放、macOS、Linux、日韩母语校对。

发版前需要的检查，等真要发版时再补。

## 改过的旧测试

| 文件 | 改了什么 | 为什么 |
| --- | --- | --- |
| tests/design-tokens.test.ts | 增加桌面色表和 CSS 两个色值入口 | 共享五套保持字节不变 |
| tests/r15-charcoal-theme.test.ts | 核对窗口返回的 isDark | 不再用底色判断明暗 |
| e2e/r39-topic.spec.ts | 核对新首发文案和报道标题可见性，原像素值记录为参考 | 竖排时间线和新增字标 |
| tests/r29/pulse-history-state.test.ts | 紧凑日期栏改用 compact 参数 | 天数已提升至工具栏 |
| e2e/r39-workspaces.spec.ts | 核对三档切换、柱形和日期选择 | 7/30 天改为单栏大图 |
| e2e/r36-library.spec.ts | 按时间下拉框选择并核对 7d | 四个时间按钮已合并 |
| e2e/r38-chrome-budget.spec.ts | 实测报道字标字色与底色 | 字标替代圆点 |
| e2e/r39-papers.spec.ts | 核对七种分类底色及单选 | 原两色假设不适用 |
| e2e/r39-workspaces.spec.ts | 收藏行检查字标 | 原圆点已替换 |

## 已知并接受

- 导出的海报、卡片和网页仍用最接近的旧配色。
- 手机同步到的是回退的旧配色。
- 蜜桃深青的颜色是看图取的近似值。
