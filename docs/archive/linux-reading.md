# Linux 阅读回归：用读者操作对照 Windows v0.1.0

对照的是仓库 Windows 标签 `v0.1.0` 的 README（4+1 视图）和 `plans/CURRENT.md` 的实测记录，不是又跑了一遍 Windows。Linux 一般安装、桌面集成及平台限制见 [Linux 验收矩阵](../linux-release.md)。

| 阅读步骤 | Windows v0.1.0 对照项 | 本门禁在 Linux 上实际检查 | 仍需另测 |
| --- | --- | --- | --- |
| 打开即读 | 不填 API Key；默认国内源、热榜、真刷新 | 干净配置冷启动后点刷新；IT之家同步时间推进、无失败、有新闻入库、可见热点标题 | 多站同时在线、海外模式、聚类与分类准确性 |
| 平台与频道 | 在应用内阅读，全文快通道 | Ctrl+K 搜索信源并点选，核对标题、正文段落、来源及 SQLite 正文；摘要或空壳不通过 | 网页抽取、登录墙、原貌网页、免费翻译 |
| 关注与收藏 | 收藏与离线快照；重开后可读 | 点收藏，核对用户锁存标记；关窗退出，禁用后端 HTTP 后重开，搜索收藏并复核全文哈希、抓取时间；可选核验配图 | 关注周期、提醒、批注、导出等独立用例 |
| Ctrl+K | 本地全文搜索 | 切到 GitHub 再按非标题正文片段搜索，点开缓存全文；不得只关弹窗；Esc 退回原查询、焦点和原视图 | 这只借用 GitHub 视图，**不算** GitHub 服务实测 |
| 本地数据 | SQLite v13、退出与重启 | 两次正常退出均检查完整性、外键及版本；只读检查数据库，不写夹具 | 历史版本迁移与备份 v4 用现有 `verify:linux` |
| 可选功能 | GitHub 开源、AI 研判台 | 不依赖密钥、不运行模型 | 需要各自的功能测试，不能凭进入视图就判通过 |

## 运行

使用已打好的本地 x64 包、普通用户、Node 24 和正常桌面会话。默认测试 `release/linux-unpacked/glassnews`，也可指定已安装的包或本地构建的 AppImage。

```bash
# 实网：有外网的测试桌面。首次启动及手动刷新使用应用默认来源，会产生真实网络访问。
GLASSNEWS_TEST_EXE=/opt/GlassNews/glassnews node scripts/archive/verify-linux-reading.mjs

# 录制与回放：仅当测试机不联网时选用。先在联网机器取得真实公开 XML。
mkdir -p artifacts/reading
curl -fSs https://www.ithome.com/rss/ -o artifacts/reading/ithome.xml
sha256sum artifacts/reading/ithome.xml

# 将 XML 放入断网测试机。仅向后端分区回放此源，其余请求返回 404；二次启动不回放。
GLASSNEWS_TEST_EXE=/opt/GlassNews/glassnews \
  node scripts/archive/verify-linux-reading.mjs --replay artifacts/reading/ithome.xml --screenshots
```

- `--slow-host` 扩大模拟机的等待时间，不改断言。`--screenshots` 才保存截图。报告在 `artifacts/reports/linux-reading-<可执行文件名>-<live或replay>.json`，检查 `passed` 及进程退出码。不同包若可执行文件同名，先另存报告再测。
- 可选 `--media <文件.json>` **仅限回放**。文件为同批所选报道的已下载公开配图数组，元素形如 `{"url":"https://img.ithome.com/…","type":"image/png","body":"原始图片字节的 Base64"}`，仅限 1–12 张、每张 ≤2 MiB。断网重启后核对落盘图片的字节摘要和阅读器实际解码数。不提供此参数不计图片通过。
- 可选 `--missing-media` 也仅限回放。在重启且所有后端 HTTP 均失败时，再选另一篇带图报道，确认不用联网也能把 RSS 正文存成快照，缺失的配图可重试，界面不承诺全部下载。该测试要求当次 RSS 至少还有另一篇满足取样条件且包含不同配图的报道。
- 取样优先级是 IT之家信源排名，选择摘要至少 220 字、标题含连续四个汉字的站内链接；没有符合条件的报道会失败，不换成虚构内容。正文提取必须通过全文快通道，未通过应结合源内容核实。
- 只使用可信、当次采集的公开响应。不要提交新闻原文、图片、临时配置或数据库；不要为通过测试禁用 Chromium 沙箱。回放只验证从 HTTP 响应到界面及磁盘的链路，无法证明 Chromium 连通性、TLS、代理或其他站点当前可用。独立 Node 探针也不能替代打包应用的实网门禁。

## 2026-12-16 复验记录（Debian 13.8 x64，普通用户，Chromium 沙箱，Xvfb 1280×720）

- 基线 `.deb`（SHA-256 以 `e102f16c` 开头）：IT之家 RSS 回放时，窗口为 1279×760。点开 Ctrl+K 的「正文」命中项后弹窗消失，停在原来的 GitHub 页，没有打开报道；已排除搜不到题名、文章未收藏、重启后缓存丢失等原因。该次只回放 XML，图片不可用。
- 候选包 `a8a508e`（`.deb` SHA-256 以 `54891a6b` 开头）：窗口为 1279×720。空档和手动刷新均得到 40 条；选中文章正文 335 字符。离线重启后时间戳、正文摘要未变，7 张 PNG 共 1,788,440 字节均和捕获内容一致且解码成功。Ctrl+K 正文结果可打开并高亮，Esc 返回保留查询、焦点与原视图。6/6 通过，两个进程均退出 0，SQLite 完整性、外键检查通过。
- 最终复验 `8ae30e6`（`.deb` SHA-256 以 `7e309360` 开头）：同一批公开响应按 `--replay … --media … --missing-media` 回放。上述 6 项全部保持通过；关闭图片响应后，用另一篇 RSS 文章验证了断网收藏：正文仍可读，缓存配图为零，缺图可重试，「本地快照」提示不承诺全部内容已缓存。合计 7/7 通过，两次退出 0，未记录页面或主进程 IPC 异常。
- 公共响应由联网主机采集，XML SHA-256 为 `43d5e5fa6a0c6f8709b08f01d3ffdf33d69ff7e77d9000652fc72508de490828`；正文 SHA-256 为 `9fb8dafa74097b83ad87990437ae172d4a5490937ae4e998b81e7f53d39d3923`。本次 **不是** 完整联网验收，也不代表所有报道都能缓存全部图片。基线与两个候选包使用了不同的配图输入，不能据此宣称修复了缺图。
