# 多 Agent 共享仓库与 MCP 接入说明（1.0.0-final）

## 1. 协作总览

打开思绪桌面端后默认进入**「协作总览」**，一屏看清当前项目连接了哪些 Agent 及各自状态：

- **🟢 绿色（主力使用中）**：当前高频推进开发的 Agent（如 Codex）。
- **🟠 琥珀橙（交接中 / 待核对）**：有新进展等待人工确认或正在交接。
- **🔵 柔蓝（已同步 · 可接手）**：已对齐最新共享记忆，随时可接力。
- **⚪ 灰色（较少使用 / 待命）**：当前低频或暂停等待接力（如 Antigravity）。

点击任意 Agent 卡片，可查看并编辑它的**具体项目位置**、**当前接力停点**、**关联会话**与**沉淀的记忆卡片**。左侧栏还提供协作总览、3D 粒子球（纯视觉展示）、MCP 仓库与明暗主题切换。

## 2. 一键接入与自动接手（生命周期钩子）

点击左侧栏 **「MCP 仓库」**，可查看 Codex、Antigravity、WorkBuddy 等 Agent 的接入状态：

- 点击 **「一键接入」/「全部接入」**：程序会先把原配置备份为 `*.threadmind.bak`，再写入 MCP 配置，不破坏原有其他 MCP 服务或项目设置；同时部署 `mcp-server.mjs` 与 `threadmind-hook.mjs` 到固定目录 `%APPDATA%\ThreadMind\`，升级软件不再提示「路径待更新」。
- 同时安装生命周期钩子（自动备份原文件）：
  - Antigravity：`~/.gemini/config/hooks.json`
  - Codex：`$CODEX_HOME/hooks.json`（默认 `~/.codex/hooks.json`）
  - WorkBuddy：`~/.codebuddy/settings.json`
- **SessionStart**：新会话开始自动注入当前项目的接手包（停点、红线、已确认决定与下一步）。
- **Stop**：长会话超过 60 秒且本轮未保存停点时，提醒一次调用 `threadmind_save_checkpoint`。
- 不支持钩子的 MCP 客户端通过 `initialize.instructions` 兜底，仍可在首次连接时获得接手提示。
- 点击 **「测试 MCP 进程」** 可现场拉起子进程，检查耗时、工具数与本地仓库连通性；**「复制 MCP 配置」/「复制接手口令」** 供其他支持 MCP 的 Agent 手动接入。

更新或重装后请重启/重连已运行的 Agent，使其看到最新工具列表与钩子。

## 3. 核心 MCP 工具（5 个）

服务直连本机 `%APPDATA%\ThreadMind\memory.db`，零外部依赖（纯 Node 内置 `node:sqlite`）：

- `threadmind_list_projects`：列出共享仓库中的项目与各 Agent 状态。
- `threadmind_get_handoff`：1 秒读取完整交接单（停点、多棒次改动文件与踩坑、红线、全部画布决定）。
- `threadmind_get_context`：按任务读取有效约束、目标、进度与相关卡片；传入 `{"project":"盐城比赛","task":"继续优化画布","limit":10}`。`limit` 为 1–50，默认 10；可传 `includeEvidence=true` 附带原话摘录（每卡最多三条、每条最多 400 字符），不裁剪约束清单。
- `threadmind_search_evidence`：按关键词检索记忆卡片与原始对话原话，返回 `hit:` / 原话出处。
- `threadmind_save_checkpoint`：保存停点并追加多棒次接力变更记录；可在 `memories` 中提交最多 8 条结构化候选（类型、标题、摘要，确有原话时附 `quote`），候选一律先入待核对，由人工确认。

工具说明：`project` 可用完整项目名或稳定项目 ID；未确认与历史卡片仅作参考，不应当作最终决定。

## 4. 这说明什么

- 新 Agent 接手时不再需要扫描整个项目目录，一次 `threadmind_get_handoff` 即拿到最新有效约束与停点。
- 本地整理与核对不调用任何云端或本地模型；所有候选须人工确认，不会未经确认修改原卡。
- 旧版额外提供的 `get_constraints`、`get_related`、`propose_memory` 已移除；相应的约束与关联信息由 `get_context` 返回。
