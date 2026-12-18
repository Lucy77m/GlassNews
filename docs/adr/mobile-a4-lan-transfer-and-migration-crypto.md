# ADR · Mobile A4 — 局域网直传、证书 Pinning 与 `.gnxfer` 加密迁移

- **状态**：Accepted（Stage A4，`v0.1.1` 开发态，零发布）
- **日期**：2026-12-18
- **影响范围**：`src/core/lan-transfer-protocol-pure.ts`、`src/mobile/engine/lan-transfer-client-service.ts`、`android/**/LanPinningVerifier.java`、`GlassNewsLanTransferPlugin.java`、`electron/backend/lan-transfer-server.ts`、`electron/ipc/lan-transfer-ipc.ts`、`electron/preload.ts`、`src/components/settings/sections/LanMobileTransferCard.tsx`。

## 背景

桌面与手机之间需要无云、无账号的本地数据迁移与同步通道，且全站坚持 HTTPS-only（`cleartextTrafficPermitted="false"` 绝不放宽）。局域网自签证书无法依赖系统 CA；迁移包需要可选携带受口令保护的凭据快照，且绝不以明文落盘。

## 决策

1. **桌面临时 HTTPS 服务器（零新依赖、`electron/main.ts` 0 diff）**：`lan-transfer-server.ts` 仅用 `node:crypto` 生成临时 ECDSA P-256 自签 X.509 v3 DER 证书；仅绑定 RFC1918 / Tailscale 私有网卡地址的随机端口；5 分钟或 1 次同步完成后自动关闭并清除密钥材料。IPC 挂载于 `electron/ipc/lan-transfer-ipc.ts`，由 `electron/ipc/index.ts` 注册。
2. **配对 URI 严格校验**：`gnpair://v1?host=...&port=...&fp=...&code=...` 由 `lan-transfer-protocol-pure.ts` 校验——仅 RFC1918/Tailscale 私有 IPv4、合法端口、64 位 hex `certFp`（证书 SHA-256）、高熵 `code`（配对码）；硬拒公网与回环地址。桌面端同时以纯 TS 生成轻量 SVG QR 展示。
3. **Android 精确证书 Pinning**：`LanPinningVerifier` 校验目标为私有 IPv4、硬拒公网/回环与 HTTP 3xx；自定义 `X509TrustManager` 仅放行证书链叶证书 SHA-256 与配对码 `certFp` 字节级精确相等的临时证书，不放宽任何系统信任或明文策略。传输仍在 TLS 之上再叠加应用层 AES-256-GCM（密钥由配对码与临时随机数派生）。
4. **双向同步与 `.gnxfer` 迁移包**：
   - 局域网会话执行字段级 LWW 双向合并（复用 R21 同步语义与墓碑），凭据、Cookie、离线正文、`external_comment_cache` 不参与。
   - `.gnxfer` 文件格式：明文头（magic/版本/盐/IV/选项标志）+ 口令派生（PBKDF2-SHA256）密钥 + AES-256-GCM 密文（复用 `src/core/sync-crypto-pure.ts`）。用户显式勾选后可选包含 WebDAV/FreshRSS/BYOK 凭据快照（仍整体在密文内）。
   - Android 导入时凭据直接写入 Android Keystore（经 `vault-bridge` 白名单前缀），绝不写入 SQLite、`settings.json`、日志或 `lan_transfer_runs` 审计表。
5. **审计脱敏**：`lan_transfer_runs` 仅记录时间、方向、条目计数、字节数与结果，不记录配对码、密钥或指纹以外的敏感信息。

## 后果

- **正面**：局域网直传全程 TLS + Pinning + 应用层加密，不改动明文策略与系统信任；桌面端零新依赖、零 `main.ts` 侵入；迁移包口令加密且凭据直落 Keystore。
- **约束/风险**：仅支持 RFC1918/Tailscale 网络，公网/回环/非 HTTPS 一律拒绝；证书为一次性临时证书，失效后需重新配对；真机与跨设备网络实测若未执行如实标 `NOT_RUN`。
