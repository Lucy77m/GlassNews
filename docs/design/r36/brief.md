# R36 · 找回资料，读到原句

基线 `main@0d36011`，2026-12-29。仅桌面，本地开发，不发布。参见[交接](spec-handoff.md)、[实施计划](implementation-plan.md)、[验收](acceptance.md)和[决策](../../adr/r36-local-library-search.md)。

读者记得「英伟达」和某次发布会，却只在一封英文邮件的后半段写过 NVIDIA。按 Ctrl+K，选「我的知识库」，输入中文。搜索结果应说明它找到了哪个名字，带出附近的原句。打开邮件，阅读器停在那个词上。读到同一对象的新报道时，相关历史也能带回那封邮件。

## 为什么做这条路径

- [R35 的后续方向](../r35/implementation-plan.md)提到了用已有词典找回中英文资料。现在搜索框没有个人资料的合并范围，热榜和资料在全站搜索中竞争同一页的位置。
- `context-recall.ts` 在 SQL 里查全文，返回前却只复核文档头 4,000 字。`library-qa-scopes.ts` 只展示开头，前两类资料还能先占完 12 条引用。通用索引正文截到 12,000 字。换语言、换资料类型和换段落都可能找不到。
- [Readwise Reader 的搜索说明](https://docs.readwise.io/reader/docs/faqs/searching)区分订阅流和资料库，覆盖标题、作者与正文。[Inoreader 的说明](https://www.inoreader.com/blog/2026/01/consume-content-your-way.html)把上传文件也纳入可搜索的阅读材料。GlassNews 采用独立的资料范围，再把实际命中词交给本机阅读器。以上仅参考公开交互说明。

## 边界

保留默认全站搜索、已保存检索、原有四档副驾驶和阅读页零命中不占位。只查询本机已有内容。禁止联网补词、模型预热、通过阅读行为建画像、改聚类与偏好排序。浏览器扩展、向量服务、发布与移动端均不在本阶段。
