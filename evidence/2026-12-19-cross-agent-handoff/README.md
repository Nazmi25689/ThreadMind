# 2026-12-19 · 跨 Agent 真机接力与互相纠错留档（比赛答辩素材）

本目录记录了 **ThreadMind（思绪）0.4.2 → 0.4.7** 在真实 Windows 桌面环境下，**Codex ↔ Antigravity** 通过本地 MCP 共享记忆仓库完成多棒次接力开发、自动实时同步及**互相发现并修复环境 Bug** 的完整一手证据。

## 1. 留档截图清单

| 编号 | 文件名 | 内容与答辩价值 |
| --- | --- | --- |
| 01 | `01-codex-cross-agent-audit.png` | **核心亮点现场**：Codex 调通 `threadmind_get_handoff` 读取到 Antigravity 写入的 3 棒接力记录、`0.4.6`、`6cd1fb7`，并主动核实本机配置，帮 Antigravity 抓出 `CODEX_HOME` 自定义目录未注册 MCP 的真实环境 Bug |
| 02 | `02-threadmind-desktop-live.png` | 桌面端 `ThreadMind.exe` 真机运行现场（与 Codex 同期对照） |
| 03 | `03-042-bubble-hub-overview.png` | `0.4.2` 气泡模块化协作总览（修复全局 `#tm-shop button` CSS 优先级覆盖后） |
| 04 | `04-044-project-switcher-clean.png` | `0.4.4` 净化后的左上角「切换项目」极简浮窗 |
| 05 | `05-044-menu-drawer-fixed.png` | `0.4.4` 修复 `#tm-rail` `z-index` 重叠后的「历史记录与设置」抽屉 |
| 06 | `06-045-global-mcp-rail.png` | `0.4.5` 将 `MCP 仓库 [全局]` 与「当前项目」逻辑拆分的双层侧边栏 |
| 07 | `07-047-codex-home-fixed-green.png` | `0.4.7` 修复 `CODEX_HOME` 后实拍：Codex 指向 `D:\OpenAI\CodexHome\config.toml`，双端齐亮绿灯 `已接入 · 就绪` |

## 2. 实测性能与闭环数据（脱敏）

- **MCP 服务响应（本机直连 `%APPDATA%\ThreadMind\memory.db`，零外部依赖）**：
  - 进程启动 + 握手 + 5 工具列表 + 项目列表：`38 ms`
  - 直连正式库只读完成 `list_projects` + `get_handoff` + `search_evidence`：`51 ms`
  - 跨进程接力写入停点与提议记忆（克隆库隔离验证）：`71 ms`
  - 另一 Agent 新进程 1 次 `threadmind_get_handoff` 完整接手：`62 ms`
- **接手包信息密度**：无需扫描整个项目目录，单次 MCP 调用即可精准带回多棒次改动文件、踩坑解法、已通过测试与画布 12 条现行决定。
- **Codex 会话发现修复验证**：切换识别 `CODEX_HOME = D:\OpenAI\CodexHome` 后，`desktop/codex.cjs` 成功发现 `1` 个项目、`38` 段真实历史会话（修复前误扫默认 C 盘旧目录）。

## 3. 多棒次接力故事线（可直接用于初赛 PPT）

1. **第 1 棒（Antigravity · 0.4.5）**：在 Codex `0.3.0` 基础上完成气泡模块化 UI、全局 MCP 仓库独立、一键接入与多棒次变更时间线，写入真实交接单。
2. **第 2 棒（Codex · 0.3.0 待命）**：暂停开发后通过思绪 MCP 读取进度，写回待命停点并提醒勿用旧包覆盖新版。
3. **第 3 棒（Antigravity · 0.4.6）**：固定 `mcp-server.mjs` 至 `%APPDATA%\ThreadMind\` 根治升级「路径待更新」，完成独立 Git 仓库 `v0.4.6` 存档。
4. **互相纠错时刻**：Codex 读取第 3 棒后额外核查本机环境，发现自定义 `CODEX_HOME` 未注册 MCP（见 `01-codex-cross-agent-audit.png`）。
5. **第 4 棒（Antigravity · 0.4.7）**：兼容 `CODEX_HOME` 同时修复 MCP 安装与历史对话发现，将配置写入 `D:\OpenAI\CodexHome\config.toml` 并全绿验通（见 `07-047-codex-home-fixed-green.png`）。

## 4. 跨 Agent 历史回溯实测（2026-12-19 23:02）

- **场景**：用户想确认 Antigravity 能否找回早期在 Codex 里“重新定位整个项目”的原始讨论记录。
- **结果**：修复 `CODEX_HOME = D:\OpenAI\CodexHome` 后，通过 `desktop/codex.cjs` 1 次精准定位到 2026-12-18 的历史会话 **《8.重新明确方向并重构》**（共 53 条消息，ID `01a287b6`），并完整还原出 4 个核心产品转折：
  1. 叫停过于复杂的「粘贴 → 检查 → 摘要」三步工具，回归「对话之间的关系」；
  2. 明确核心痛点：跨对话找细节难、需要分类可视化、气泡增删改及查看连带影响；
  3. 实测 3D 空间与 Obsidian 散点图后，果断砍掉 3D；
  4. 最终拍板「纯 2D 无限画布 + 分层展开 + 局部聚焦」。
- **沉淀方式**：已将该条核心决定以「待核对」候选记忆卡片形式提议写入 `memory.db`（主题：`方向定位`），保留用户拍板与锁定权；原始完整聊天记录不入 Git。
