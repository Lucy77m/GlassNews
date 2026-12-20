# R24 交接

[已确认原件](implementation-plan.md) 第 5 节定义波次，第 6 节定义红线。起点 c514065，开发版本 0.1.1，本地 main，禁止发布。

W0 锁定语料、R22/R23 schema、冻结目录和当时旧包，逐波实测见[验收](acceptance.md)。R28 收拢现行生成物后，历史 SHA-256 清单仍可用 `git show 219980f0504b0c0de2e349202ca1cf7d2ee3be06:artifacts/r24/baseline-sha256.txt` 完整取回（对象 `4125b4a725991208bbe141d195d022ab0e022954`）；旧校验不作为新发行物的证明。W1 只启用稳定性、数据健康与 SQLite v23，保持备份 v4 和 MCP 51/9/7。
