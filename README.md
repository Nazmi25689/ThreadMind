# 思绪 · ThreadMind（1.1.0 · 记忆治理升级）

**让不同 AI Agent 共用同一个本地项目记忆仓库**——在 Codex、Antigravity、WorkBuddy、Claude Code 等智能体之间切换时，无需反复让新 Agent 扫描整个项目文件夹，1 秒读取红线、决定、接力停点与变更记录，实现无缝衔接。

> **环境要求**：Windows x64 桌面端免安装双击即用；**启用 MCP 共享记忆与生命周期钩子需本机安装 Node.js 22.5+**（使用内置 `node:sqlite`，零外部依赖）。

## 3 分钟快速上手（下载即用）

1. 前往 [Releases 最新版](https://github.com/Nazmi25689/ThreadMind/releases/latest) 下载 `ThreadMind-win-x64-*.zip`，**解压整个文件夹**（不要只复制单个 `.exe`），双击 `ThreadMind.exe` 启动。
2. 如 Windows Defender SmartScreen 提示「未识别的应用」，点 **「更多信息 → 仍要运行」**（开源免费工具暂未购买商业代码签名证书）。
3. **跨 Agent 共享记忆**：先在终端运行 `node -v` 确认本机已安装 **Node.js 22.5+**（若未安装或版本过低，请从 [nodejs.org](https://nodejs.org/) 下载 LTS 版）；再打开软件左侧 **「MCP 仓库」→ 点击「一键接入」**（会自动备份原配置为 `.threadmind.bak`），最后重启或重连你的 Agent（Codex / Antigravity / WorkBuddy / Claude Code）即可生效。

## 核心特性

- **多 Agent 协作总览（气泡模块化界面）**：一眼看清当前项目连接了哪些 Agent，用颜色区分状态（🟢 主力使用中 / 🟠 交接中 / 🔵 已同步 / ⚪ 待命），顶部展示**记忆健康与 Token 治理看板**（活跃/试用/待复核/已归档分布、累计节省 Token 与过滤次数）。
- **WAL + FTS5 关系表存储（零外部依赖）**：纯 Node 内置模块（`node:sqlite`）直连本机 `%APPDATA%\ThreadMind\memory.db`，启用 `WAL`、`foreign_keys` 与 `busy_timeout = 5000`，拆出 `projects`、`memory_cards`、`handoff_runs`、`memory_anchors`、`evidence_links`、`recall_traces` 6 张表及 FTS5 全文索引；首次打开旧库自动备份 `.pre-v1.1.bak` 并无损迁移。
- **分级自动入库 + 冲突才拦截 + 自动冷归档**：用户显式指令或带客观验证证据的记忆自动标为 `已确认`；纯 Agent 推理经验标为 `试用中`（可低权重召回）；跨棒次/跨 Agent 印证自动转正；超 7 天零命中 `试用中` 自动移入冷归档（普通读取不重置有效期）；仅覆盖红线或冲突 `已确认` 核心决定时拦截待拍板；前端支持一键「撤销/拉黑」。
- **代码文件指纹锚定（自动标 Stale）**：写入停点时自动计算改动文件 SHA256 与 Git HEAD（纯 `node:fs`，零 git 子进程）；`session-start` 钩子单次批量扫描文件哈希，已修改或删除的文件关联记忆自动标为 `待复核 (stale)` 并从默认热召回过滤。
- **多 Agent 暂存分支（Staging）**：`threadmind_save_checkpoint` / `threadmind_get_context` 支持可选 `branch_id`（默认 `main`），并行 Agent 互不传染；提供 `mergeBranch`（验证通过合入 `main`，失败仅提炼 `[避坑]` 经验并归档其余卡片）。
- **全局 MCP 共享记忆仓库（5 个核心工具）**：
  - `threadmind_list_projects`：列出项目与各 Agent 状态
  - `threadmind_get_handoff`：1 秒读取完整交接单（停点、多棒次改动文件与踩坑、红线、全部画布决定）
  - `threadmind_get_context`：按任务读取有效约束、目标、进度和相关卡片（支持 `branch_id` 与 `includeStale`）
  - `threadmind_search_evidence`：按关键词精准检索原话证据
  - `threadmind_save_checkpoint`：保存停点、追加多棒次接力变更记录，并可在 `memories` 中提交最多 8 条分级记忆候选
- **自动生效的生命周期钩子**：一键接入时同时部署 MCP 与 Agent 钩子（自动备份原配置为 `.threadmind.bak`）；新会话开始时自动注入当前项目的接手包与 stale 告警，长会话超过 60 秒且本轮未保存停点时提醒一次保存。不支持钩子的客户端通过 `initialize.instructions` 兜底。
- **本地优先隐私设计**：免注册、默认离线，应用内不接入任何 AI 模型或凭据，所有项目数据与对话保存在本机 SQLite（未加密，请勿直接分享数据库文件）。

## 界面预览

| 协作总览 | 3D 粒子球 | 核对与资料 | 项目进展 |
|---|---|---|---|
| ![协作总览](assets/screenshots/01-collab-overview.png) | ![3D 粒子球](assets/screenshots/02-particle-orb.png) | ![核对与资料](assets/screenshots/03-review-inbox.png) | ![项目进展](assets/screenshots/04-project-progress.png) |

早期历史设计截图已归档至 `assets/screenshots/legacy/`。

## 目录结构

```text
ThreadMind/
├── app/
│   ├── frontend/          # Electron 桌面端 + Vite 工作台 + MCP 服务
│   │   ├── desktop/       # 主进程、SQLite 存储、Codex/Antigravity/WorkBuddy 适配器、MCP 安装器与钩子
│   │   ├── server/        # mcp-server.mjs（5 工具）、threadmind-hook.mjs（自动接手钩子）
│   │   ├── src/canvas/    # 气泡总览（hub-view.js / hub.css）、3D 粒子球与明暗主题
│   │   └── scripts/       # 自动化测试与 Windows 打包脚本
│   └── backend/           # 早期 FastAPI 后端原型
├── docs/                  # 产品定义、MCP 接入、Windows 版与验收文档
├── evidence/              # 历史验证记录与实测留档
└── DEV_LOG.md             # 真实踩坑与解决过程记录
```

## 本地开发与验证

```powershell
cd app/frontend
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build:web
npm.cmd run verify:desktop
node scripts/verify-governance.mjs
node scripts/verify-storage-recovery.mjs
node scripts/verify-mcp.mjs
node scripts/verify-mcp-installer.mjs
node scripts/verify-hooks.mjs
node scripts/verify-codex.mjs
```

打包 Windows 免安装版：

```powershell
cd app/frontend
npm.cmd run build:web
& .\scripts\package-windows.ps1
```

## 常见问题（FAQ）

- **Q：`node -v` 低于 22.5，或提示找不到 `node:sqlite` 怎么办？**
  请升级到 **Node.js 22.5+**（推荐直接装 [nodejs.org](https://nodejs.org/) 的最新 LTS 版），重启终端与 Agent 客户端后重新点击软件内的「一键接入」。
- **Q：我的数据存在哪里？会上传云端吗？**
  全部保存在本机 `%APPDATA%\ThreadMind\memory.db`（纯本地离线，应用内不接入任何 AI 模型或云端接口）。数据库文件**未加密**，请勿直接对外分享该文件。
- **Q：怎么卸载并恢复原来的 Agent 配置？**
  在软件左侧「MCP 仓库」里点击卸载即可自动清理注入项；如需手动还原，每个被修改的配置文件同目录下都留有 `.threadmind.bak` 备份，覆盖回去即可。
- **Q：安装或使用时卡住了去哪里反馈？**
  欢迎直接 [提交 Issue](https://github.com/Nazmi25689/ThreadMind/issues/new/choose)，附上你的 Windows 版本、`node -v` 输出、使用的 Agent 和卡住的步骤截图，我们会优先修复。

## 相关文档

- [多 Agent 共享仓库与 MCP 接入说明](docs/多Agent共享仓库与MCP接入.md)
- [Windows 本地版使用与验证](docs/Windows本地版.md)
- [多来源同步与版本验收](docs/多来源与版本验收.md)
- [双场景对照实验（含 v1.1 治理前后对比）](docs/双场景对照实验.md)
- [开发踩坑日志 DEV_LOG.md](DEV_LOG.md)
- [V1 产品定义](docs/V1产品定义.md)
