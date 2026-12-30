# GlassNews 剪藏伴侣扩展（MIT）

[简报](../../docs/design/r37/brief.md) · [交接](../../docs/design/r37/spec-handoff.md) · [ADR](../../docs/adr/r37-browser-clipper-and-batch-capture.md)

零常驻权限的双浏览器（Chromium MV3 / Firefox MV3）剪藏扩展：只申请 `activeTab`、`scripting`、`contextMenus`、`storage`，仅在用户点击弹窗、右键菜单或快捷键时读取当前页；不含后台爬站、Cookie 读取或远程加载代码。

## 安装发布包

从 GlassNews Release 下载对应浏览器的 ZIP，并核对 SHA-256。

- **Chromium 系浏览器**（Chrome、Edge、Brave 等）：解压 `glassnews-clipper-chromium-<版本>.zip`，打开 `chrome://extensions`，开启开发者模式，点「加载已解压的扩展程序」并选择解压后的文件夹。文件夹要一直保留。
- **Firefox**：打开 `about:debugging#/runtime/this-firefox`，点「临时载入附加组件」并选择 `glassnews-clipper-firefox-<版本>.zip`。扩展未经 Mozilla 签名，重启浏览器后要重新载入。

扩展没有上架浏览器商店，也不会自动更新。

## 从源码构建

```bash
node scripts/build-clipper.mjs   # 生成未打包目录
pnpm package:clipper             # 审计后生成 release/ 下两个 ZIP
```

输出 `out/extensions/chromium/` 与 `out/extensions/firefox/`，并在构建末尾强制审计双 Manifest 权限白名单与四语键集一致性。

## 剪藏怎么入库

所有剪藏都只预填 GlassNews 确认面板，由用户点击确认后才写库；可选本机回环桥默认关闭，口令只保存在 GlassNews 的 `safeStorage` 与本扩展本机存储中。
