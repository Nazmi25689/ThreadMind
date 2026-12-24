# 思绪 · ThreadMind（1.0.0-final）

**让不同 AI Agent 共用同一个本地项目记忆仓库**——在 Codex、Antigravity、WorkBuddy、Claude Code 等智能体之间切换时，无需反复让新 Agent 扫描整个项目文件夹，1 秒读取红线、决定、接力停点与变更记录，实现无缝衔接。

## 核心特性

- **多 Agent 协作总览（气泡模块化界面）**：一眼看清当前项目连接了哪些 Agent，用颜色区分状态（🟢 主力使用中 / 🟠 交接中 / 🔵 已同步 / ⚪ 待命），点击进入独立详情页查看工作目录、接力停点、历史对话与沉淀记忆。
- **全局 MCP 共享记忆仓库（零外部依赖）**：纯 Node 内置模块（`node:sqlite`）实现的 stdio MCP 服务，直连本机 `%APPDATA%\ThreadMind\memory.db`，提供 5 个核心工具：
  - `threadmind_list_projects`：列出项目与各 Agent 状态
  - `threadmind_get_handoff`：1 秒读取完整交接单（停点、多棒次改动文件与踩坑、红线、全部画布决定）
  - `threadmind_get_context`：按任务读取有效约束、目标、进度和相关卡片
  - `threadmind_search_evidence`：按关键词精准检索原话证据
  - `threadmind_save_checkpoint`：保存停点、追加多棒次接力变更记录，并可在 `memories` 中提交最多 8 条结构化候选
- **自动生效的生命周期钩子**：一键接入时同时部署 MCP 与 Agent 钩子（自动备份原配置为 `.threadmind.bak`）；新会话开始时自动注入当前项目的接手包，长会话超过 60 秒且本轮未保存停点时提醒一次保存。不支持钩子的客户端通过 `initialize.instructions` 兜底，无需每次口头交代。
- **纯本地整理与人工核对**：增量同步只在本机扫描已绑定来源和已导入会话，过滤环境说明、工具行、围栏代码等噪音；Agent 提交的候选与深度整理建议一律先入待核对，由人工确认后才改变卡片。深度整理只做本地规则推演与离线查重，**不调用任何云端或本地模型，不会未经确认修改原卡**。
- **现代化工作台**：气泡协作总览 + 3D 粒子球（纯视觉展示）+ 明暗主题切换（左侧栏底部按钮，随工作区保存）；支持撤销/重做、项目切换、历史会话导入、自动同步与手动「同步并整理」。
- **本地优先隐私设计**：免注册、默认离线，应用内不接入任何 AI 模型或凭据，所有项目数据与对话保存在本机 SQLite（未加密，请勿直接分享数据库文件）。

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

## 相关文档

- [多 Agent 共享仓库与 MCP 接入说明](docs/多Agent共享仓库与MCP接入.md)
- [Windows 本地版使用与验证](docs/Windows本地版.md)
- [多来源同步与版本验收](docs/多来源与版本验收.md)
- [开发踩坑日志 DEV_LOG.md](DEV_LOG.md)
- [V1 产品定义](docs/V1产品定义.md)
