# 思绪 · ThreadMind（1.0.0-rc.3）

**让不同 AI Agent 共用同一个本地项目记忆仓库**——在 Codex、Antigravity、Claude Code 等智能体之间切换时，无需反复让新 Agent 扫描整个项目文件夹，1 秒读取红线、决定、接力停点与变更记录，实现无缝衔接。

## 三级整理

1. 本地过滤。协作总览开启增量同步后，只在本机扫描已绑定来源和已导入会话。即使配置了模型，后台同步也不会调用它。整理前过滤常见环境说明、工具行、围栏代码、部分堆栈和附件占位，同批相同消息共用候选并保留原文位置。过滤仅影响候选，不能保证去除所有敏感内容。手动选择对话的 API 整理仍会发送过滤后的消息和主题名。
2. Agent 阶段提炼。连接支持 0.7.1 的 MCP 后，Agent 可在 threadmind_save_checkpoint 的 memories 中提交最多 8 条结构化候选，使用当前上下文，无需思绪再调用一次模型。示例为 `{"project":"示例项目","agent":"codex","currentTask":"已完成原型","memories":[{"type":"决策","title":"界面方向","summary":"用户选择二维画布","quote":"确定用二维"}]}`。仅在确有原话时提供 quote。类型、标题、摘要相同则跳过。交接与新增候选同事务保存。候选须人工确认，旧 Agent 未传 memories 时仍可保存停点。已有项目可重新保存接力规则以提示 Agent 使用新字段。
3. 卡片深度整理。协作总览显示变化数量，累计 8 张时强调提醒，按需点「深度整理」。每批最多 16 张变化卡和 8 张参考卡。离线查重只建议与已确认卡相同的记录。可预览并主动发送卡片字段到所选模型，原话、文件、出处和路径字段不参与请求。卡片摘要本身可能含敏感内容，请核对。仅本地项目和命中敏感规则时不提供发送按钮。

模型可建议重复、冲突、依赖、补充、替代、归类或归档。点开建议在本机回查证据，勾选后完成本批。重复会补充出处，旧卡留作历史。归档沿用已替代状态。未经选择的建议不改变卡片，但完成本批会标记检查进度。关闭弹窗不记进度，可撤销或重置后重新检查。没有定时后台模型请求。离线规则与 AI 结果均需用户核对。

在 app/frontend 运行 `node scripts/verify-tiers.mjs` 验证各层边界，运行 `npm.cmd run verify:desktop` 验证桌面流程。

## 按任务找记忆

桌面端在当前项目左侧选择「按任务找记忆」。展开证据，点击标题回到画布。默认本地检索，勾选仅本地的项目不会启用 AI 排序。其他项目只有在配置模型、核对预览并点击发送后，才会把任务和本次候选标题、摘要交给模型重排。摘录、会话和路径字段不随请求发送，摘要里仍可能包含敏感内容。

三个新增 MCP 工具均为只读，要求唯一完整项目名或稳定项目 ID。用 `threadmind_get_context` 传入 `{"project":"盐城比赛","task":"继续优化画布","limit":10}`。将结果中的卡片 id 传给 `threadmind_get_related` 的 cardId 查看关系。只需要约束时用 `threadmind_get_constraints`。按需传 includeEvidence=true，每卡最多三条摘录，每条最多 400 个字符。limit 为 1–50，默认 10，不裁剪约束清单。

匹配依据为标题、主题、摘要的中英文关键词、少量同义词和直接连线。同分优先近期有变更的卡片。不搜索未整理的原文，原文检索仍用 threadmind_search_evidence。pending 和 review 需要人工确认，history 仅供追溯。重连 Agent 后检查工具列表，旧版仅有 5 个工具。已有项目规则不会静默更新，可从项目设置重新保存规则。

## 核心特性

- **多 Agent 协作总览（气泡模块化界面）**：一眼看清当前项目连接了哪些 Agent，用颜色区分状态（🟢 主力使用中 / 🟠 交接中 / 🔵 已同步 / ⚪ 待命），点击进入独立详情页查看工作目录、接力停点、历史对话与沉淀记忆。
- **全局 MCP 共享记忆仓库（零外部依赖）**：纯 Node 内置模块（`node:sqlite`）实现的 stdio MCP 服务，直连本机 `%APPDATA%\ThreadMind\memory.db`，提供 8 个工具：
  - `threadmind_list_projects`：列出项目与各 Agent 状态
  - `threadmind_get_handoff`：1 秒读取完整交接单（停点、多棒次改动文件与踩坑、红线、全部画布决定）
  - `threadmind_get_context` 按任务读取有效约束、目标、进度和相关卡片
  - `threadmind_get_constraints` 读取已生效的约束与锁定项
  - `threadmind_get_related` 读取指定卡片、直接关联与原话摘录
  - `threadmind_search_evidence`：按关键词精准检索原话证据
  - `threadmind_save_checkpoint`：保存停点并追加多棒次接力变更记录
  - `threadmind_propose_memory`：提议待核对记忆（强制保护已锁定红线）
- **一键永久接入**：自动备份原配置（`.threadmind.bak`），将 `mcp-server.mjs` 部署至固定目录 `%APPDATA%\ThreadMind\mcp-server.mjs`，升级软件不再提示「路径待更新」。
- **纯 2D 记忆画布**：按主题分区呈现项目决定、约束、痛点与思路演变，支持原话溯源、锁定红线、撤销重做与命名里程碑。
- **新手指引、决策演变与批量核对（1.0.0-rc.3）**：空项目 3 步上手卡与 4 步交互新手指引；「项目历程」集成锁定红线/共识/替代演变链；核对收件箱支持关键词筛选与批量确认/驳回（一键撤销）；健康面板支持一键清理衍生向量缓存与安全合并重复副本；支持 Windows 休眠唤醒监听恢复与画布快捷键（`Ctrl+F`、`0`、`+/-`、`Ctrl+Y`）。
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
