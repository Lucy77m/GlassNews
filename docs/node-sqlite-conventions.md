# node:sqlite 项目级约定（草稿）

> **定位**：本文是 [AGENTS.md](../AGENTS.md) 第 7 条（单栈隐私边界）与第 9 条（持久层与发版基线）的技术细则，只做展开、不改变任何已冻结边界（schema v14、备份 v4、`0.1.1` 开发态不发布）。
> **状态**：草稿，供审阅；每条约定后附现行代码依据（`文件:行号`），便于逐条核对。
> **适用范围**：`electron/backend/database.ts` 及其所有使用 `DatabaseSync` 的主进程模块、`electron/backup-service.ts`、`electron/backend/search-index.ts`、`electron/backend/storage-maintenance.ts`，以及新增的任何本地持久化代码。

---

## 0. 硬边界（不可协商）

1. 持久层**只用 Node 内置 `node:sqlite` 的 `DatabaseSync`**。禁止引入 `better-sqlite3`、`sqlite3`、`sql.js`、Prisma、Drizzle 或任何第三方 ORM/驱动（AGENTS.md §7「Electron 主进程单栈」）。
2. 数据库**只在 Electron 主进程访问**；渲染进程一律经 IPC，不得在 renderer 或 `src/` 侧出现任何 `DatabaseSync` 引用。
3. 数据库文件固定在 `app.getPath('userData')/glassnews.db`（`database.ts:27-29`）。禁止改路径、禁止放网络盘 / NFS / SMB（WAL 在网络文件系统上不安全）。
4. **绝不**把 API Key、Bearer Token、Webhook URL/Token/Secret、`credentials.enc` 内容写入 SQLite 或任何备份产物（AGENTS.md §44、§48）。SQLite 只存业务数据与脱敏后的元数据。

---

## 1. 连接与句柄

1. **单一句柄 + 懒加载**：全局只保留一个 `DatabaseSync` 实例，由 `getDatabase()` 懒创建（`database.ts:10, 385-395`）。禁止在业务模块里各自 `new DatabaseSync(...)` 指向主库——备份服务里对副本开的只读实例是唯一例外（`backup-service.ts:1069`）。
2. **每次打开连接必须设置**（`database.ts:391`）：
   - `PRAGMA journal_mode = WAL`（落盘持久，只需设一次，但重复设无害）
   - `PRAGMA foreign_keys = ON`（**逐连接**，默认 OFF，每个新连接都必须设）
   - 今后如新增 `busy_timeout` / `synchronous`，按"逐连接"处理，不要假设上次设置还在。
3. **自定义函数必须显式声明确定性**：`gn_casefold` 用 `{ deterministic: true, directOnly: true }` 注册（`database.ts:392`）。新增 SQL 函数沿用这两项，否则 FTS/索引结果不可复现。
4. **句柄失效靠 revision，不靠猜**：`databaseRevision` 是"数据库内容被整体换掉"的信号；恢复成功后必须调用 `invalidateDatabaseRevision()`（`database.ts:22-25, 401`）。长任务用 `captureDatabaseCancellation()` 拿取消令牌（`database.ts:17-20`），凡跨 await 的批量写/重建，都要在循环里检查令牌。
5. **关闭即失效**：`closeDatabase()` 必须 `close()` 并 `invalidateDatabaseRevision()`（`database.ts:397-402`）。测试用 `resetDatabaseForTests()`，不要直接改内部变量。

---

## 2. Schema 与迁移

1. **版本号存在表内**：使用 `schema_meta(key='version', value=<数字字符串>)`（`database.ts:34-38`），**不用** `PRAGMA user_version`。读取时一律 `Number(row?.value ?? 0)`，空值按 0 处理。
2. **唯一迁移入口**：所有 DDL 集中在 `migrateDatabase(db)`（`database.ts:31-370`）。禁止在业务代码里散落 `CREATE TABLE` / `ALTER TABLE` / `CREATE INDEX`。
3. **整体事务**：迁移体用 `BEGIN` … `COMMIT` 包裹，`catch` 中 `ROLLBACK` 后原样抛出（`database.ts:32, 365-369`）。禁止在迁移中途拆出独立提交。
4. **纯增量、只加不减**：
   - 建表/建索引一律 `CREATE ... IF NOT EXISTS`；
   - 加列一律走 `ensureColumn(db, table, name, def)`（`database.ts:372-383`），其内部先 `PRAGMA table_info` 判断再 `ALTER TABLE ADD COLUMN`；
   - **禁止** `DROP TABLE` / `DROP COLUMN` / 重建已有表 / 改变已有列类型 / 给已有列加 `NOT NULL` 而无默认值。
5. **版本块追加在末尾**：每块形如
   ```
   const vNCheck = Number(读版本)
   if (vNCheck < N) { …DDL + 数据回填…; INSERT OR REPLACE INTO schema_meta VALUES ('version','N') }
   ```
   新版本只能追加，不得改写历史版本块（现有 v2→v14 全部遵循此模式，`database.ts:36-337`）。版本号只升不降。
6. **幂等是硬要求**：迁移对同一库重复执行结果必须完全一致。数据回填用 `COALESCE` / `UPDATE ... WHERE 列为 NULL` / `INSERT OR IGNORE`（如 v14 `database.ts:289-294`、v13 `database.ts:265`）。
7. **启动自愈与版本门禁分离**：与版本无关的自愈（running→aborted、`has_debate`/`has_swarm` 对齐、触发器重建）放在版本块之后、`COMMIT` 之前（`database.ts:338-364`），同样必须幂等；不要把它们塞进某个 `if (vN < N)` 里，否则老库升级时会漏执行。
8. **索引队列靠触发器**：`index_pending` 的 AFTER INSERT/UPDATE/DELETE 触发器在此统一创建（`database.ts:355-364`）。`UPDATE` 触发器带 `WHEN` 过滤无关字段变化；新增需索引的表时，在同一处补齐触发器。

---

## 3. FTS5 全文检索

1. **分词器固定 `trigram`**（`database.ts:184-190`），因应用需支持中/日/韩子串检索；不要改成默认 `unicode61`。`doc_id` 声明为 `UNINDEXED`。
2. **双表同步**：`search_index_docs`（结构化）+ `search_index_fts`（虚表）。删除时必须同时删两张表（`storage-maintenance.ts:547-548`、`search-index.ts:260`），禁止只删其一。
3. **增量更新走队列**：写路径只 `INSERT OR IGNORE INTO index_pending`（`search-index.ts:229`），由 `writeIndex` 消费；不要在业务事务里直接改 FTS 表。
4. **重建用 SAVEPOINT**：`rebuildSearchIndex` 用 `SAVEPOINT gn_rebuild_search_index`，失败 `ROLLBACK TO` + `RELEASE`（`search-index.ts:256, 532-534`）。禁止用 `BEGIN` 嵌套在外部事务中。
5. **全量重建信号**：`schema_meta` 的 `search_dirty` 标记优先于 `index_pending`（`search-index.ts:236`）。新增改索引结构的迁移必须同时置 `search_dirty`。
6. **查询双模式降级**：默认 `fts5`，不可用时自动降级 `LIKE`（`search-index.ts:634, 701`）。新增查询条件时两条分支都要改，保持结果语义一致。

---

## 4. 备份 / 恢复 / 维护

1. **备份前先 flush + 校验**：`PRAGMA wal_checkpoint(TRUNCATE)` → 检查 `busy` → `PRAGMA integrity_check` 必须为 `ok` → 再 `copyFileSync` 主库文件（`backup-service.ts:1052-1054, 1066-1073`）。禁止直接 `cp` 活动 WAL 库。
2. **副本二次校验**：复制出的 `.bak` 用 `new DatabaseSync(copy, { readOnly: true })` 再跑一次 `integrity_check`（`backup-service.ts:1069-1072`）。
3. **恢复是"预写日志 + 快照"事务**：恢复前写 `restore-pending.json` 日志并建 `pre-restore-<stamp>` 快照（`backup-service.ts:1129, 1046-1076`）；崩溃后由 `recoverPendingRestore()` 回滚（`backup-service.ts:1130-1135`）。禁止把恢复做成不可中断的单步覆盖。
4. **恢复替换库文件时必须清理伴随文件**：先删 `<db>-wal` 与 `<db>-shm`，再覆盖主库（`backup-service.ts:1113-1121`），否则 WAL 会把旧数据重放回来。
5. **恢复主事务**：`db.exec('BEGIN')` … `COMMIT`，异常 `ROLLBACK`（`backup-service.ts:1164, 1425, 1453`）。
6. **维护顺序固定**：批量 `DELETE` 之后依次 `PRAGMA wal_checkpoint(TRUNCATE)` → `VACUUM` → `PRAGMA optimize`（`storage-maintenance.ts:621-624`）。`retentionDays<=0` 时只做 checkpoint + VACUUM，不删数据（`storage-maintenance.ts:377-385`）。
7. **保留期语义不得随意改**：阅读态数据下限 `max(retentionDays, 90)` 天（`storage-maintenance.ts:406`）；有高亮的正文受保护不清理（`storage-maintenance.ts:250`）。调整保留策略属变更冻结边界，需另行确认。

---

## 5. 验证清单（新增任何数据库改动必过）

按最小必要原则选取，优先跑能覆盖本次改动的现有检查：

- `pnpm typecheck` —— `node:sqlite` 类型与 `DatabaseSync` 用法
- `pnpm test` —— 至少包含以下相关用例：
  - `tests/r8-schema-and-settings.test.ts`、`tests/r9-schema-and-contracts.test.ts`、`tests/r10-schema-and-backup.test.ts`（schema/迁移/备份）
  - `tests/r7-backup-restore.test.ts`、`tests/r8-backup-v2.test.ts`（恢复与回滚）
  - `tests/r8-fts-search.test.ts`（FTS5）
  - `tests/r15-lifecycle-v14.test.ts`（v14 生命周期）
  - 涉及规则/Webhook 时：`tests/r15-rule-engine.test.ts`、`tests/r15-webhook-dispatcher.test.ts`
- `pnpm verify:r11` —— R11 数据/性能/迁移单测 + 独立桌面 E2E（先 `pnpm build`）
- `pnpm verify:r7` —— 桌面验收

**新增迁移的额外要求**：必须同时补一个"从上一版本库升级"的测试用例，断言（a）版本号更新、（b）新增列/表存在、（c）旧数据未丢、（d）重复执行幂等。

---

## 6. 变更流程

1. 新版本号 = 当前 `schema_meta.version` + 1；只追加版本块，不改历史块。
2. 先改 `docs/system-architecture.md` 的 schema 契约描述，再改代码，最后补测试。
3. 同步更新 AGENTS.md §9 的 "schema vXX" 表述——**但这一步需用户明确要求**，因为 §9 属冻结边界。
4. 若改动触及备份格式（当前 v4），须单独评估兼容性：`v4` 必须继续可读 v1–v4，且绝不导出凭据 / Webhook 密钥 / 离线正文 / 会话 / 图片。

---

## 附录：证据索引

| 约定主题 | 主要依据 |
|---|---|
| 单例 / 路径 / PRAGMA / 自定义函数 / revision | `electron/backend/database.ts:10-29, 372-407` |
| 迁移事务 / schema_meta 版本 / ensureColumn | `electron/backend/database.ts:31-383` |
| FTS5 trigram / 触发器索引队列 | `electron/backend/database.ts:184-190, 355-364` |
| 增量索引 / SAVEPOINT 重建 / 双模式查询 | `electron/backend/search-index.ts:229-260, 526-534, 634-701` |
| 备份快照 / checkpoint / 回滚 / 伴随文件清理 | `electron/backup-service.ts:1046-1135, 1164-1453` |
| 维护顺序 / 保留期 | `electron/backend/storage-maintenance.ts:377-385, 406, 621-624` |
| 冻结边界（schema v14 / 备份 v4 / 单栈） | `AGENTS.md` §7、§9、§44、§48 |
