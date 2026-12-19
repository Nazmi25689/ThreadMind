# 思绪 · ThreadMind（0.4.6）

**让不同 AI Agent 共用同一个本地项目记忆仓库**——在 Codex、Antigravity、Claude Code 等智能体之间切换时，无需反复让新 Agent 扫描整个项目文件夹，1 秒读取红线、决定、接力停点与变更记录，实现无缝衔接。

## 核心特性

- **多 Agent 协作总览（气泡模块化界面）**：一眼看清当前项目连接了哪些 Agent，用颜色区分状态（🟢 主力使用中 / 🟠 交接中 / 🔵 已同步 / ⚪ 待命），点击进入独立详情页查看工作目录、接力停点、历史对话与沉淀记忆。
- **全局 MCP 共享记忆仓库（零外部依赖）**：纯 Node 内置模块（`node:sqlite`）实现的 stdio MCP 服务，直连本机 `%APPDATA%\ThreadMind\memory.db`，提供 5 个工具：
  - `threadmind_list_projects`：列出项目与各 Agent 状态
  - `threadmind_get_handoff`：1 秒读取完整交接单（停点、多棒次改动文件与踩坑、红线、全部画布决定）
  - `threadmind_search_evidence`：按关键词精准检索原话证据
  - `threadmind_save_checkpoint`：保存停点并追加多棒次接力变更记录
  - `threadmind_propose_memory`：提议待核对记忆（强制保护已锁定红线）
- **一键永久接入**：自动备份原配置（`.threadmind.bak`），将 `mcp-server.mjs` 部署至固定目录 `%APPDATA%\ThreadMind\mcp-server.mjs`，升级软件不再提示「路径待更新」。
- **纯 2D 记忆画布**：按主题分区呈现项目决定、约束、痛点与思路演变，支持原话溯源、锁定红线、撤销重做与命名里程碑。
- **本地优先隐私设计**：免注册、默认离线，所有项目数据与对话保存在本机 SQLite。

## 目录结构

```text
ThreadMind/
├── app/
│   ├── frontend/          # Electron 桌面端 + Vite 2D 工作台 + MCP 服务
│   │   ├── desktop/       # 主进程、SQLite 存储、Codex/Antigravity 适配器、MCP 一键接入
│   │   ├── server/        # mcp-server.mjs、AI 整理中间件
│   │   ├── src/canvas/    # 气泡模块化 UI（hub-view.js / hub.css）与纯 2D 画布
│   │   └── scripts/       # 自动化测试与 Windows 打包脚本
│   └── backend/           # 早期 FastAPI 后端原型
├── docs/                  # 产品定义、MCP 接入与验收文档
├── evidence/              # 历史验证记录与模型调用报告
└── DEV_LOG.md             # 真实踩坑与解决过程记录
```

## 本地开发与验证

```powershell
cd app/frontend
npm.cmd ci
npm.cmd run build:web
node scripts/verify-web.cjs
node scripts/verify-mcp.mjs
node scripts/verify-mcp-installer.mjs
node scripts/verify-codex.mjs
node scripts/verify-organize.mjs
```

打包 Windows 免安装版：

```powershell
cd app/frontend
npm.cmd run build:web
& .\scripts\package-windows.ps1
```

## 相关文档

- [多 Agent 共享仓库与 MCP 接入说明](docs/多Agent共享仓库与MCP接入.md)
- [开发踩坑日志 DEV_LOG.md](DEV_LOG.md)
- [V1 产品定义](docs/V1产品定义.md)
