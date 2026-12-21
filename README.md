# 思绪 · ThreadMind（v1.0.0-rc.3）

**给你的所有 AI，装一个共同的本地记忆库。**

当你同时使用 **Codex**、**Antigravity**、**WorkBuddy** 等多个 AI 工具做长周期项目时，不再需要换一个窗口就把背景重讲一遍，也不怕重要红线和已否决方案被遗忘。

![RC3 纯 2D 记忆画布](assets/screenshots/05-rc3-canvas-light.png)

## 真实跨 AI 协作效果

右侧 WorkBuddy 未调用 MCP，仅在对话框回复；思绪自动增量入库后，左侧 Antigravity **25 秒后直接读回对方原话**，全程零复制粘贴。

![Antigravity 与 WorkBuddy 分屏跨 AI 实拍](assets/screenshots/08-cross-ai-split-screen.png)

## 快速上手（Windows 64 位）

1. **只打开桌面版（看画布、导聊天、离线整理）**
   - 前往本仓库 **Releases** 页面下载 `ThreadMind-win-x64-1.0.0-rc.3.zip`
   - **解压整个文件夹**，双击 `ThreadMind.exe` 即可运行（**无需安装 Node.js**，无需启动网页服务）
   - 若 Windows 提示未签名应用，点击「更多信息 → 仍要运行」

2. **启用「跨 AI 自动共享记忆（MCP）」**
   - 需先在本机安装 **Node.js 22.5+**（内置 `node:sqlite`）
   - 打开《思绪》→ 进入「MCP 共享仓库」→ 点击 **「一键接入 MCP」**
   - 重启 Codex / Antigravity / WorkBuddy 后生效（程序会自动备份原有配置文件为 `.threadmind.bak`）

3. **启用云端问答（可选）**
   - 默认纯离线可用；如需使用「问思绪」与「按需深度整理」，在软件「AI 接入」中配置 OpenCSG 接口（`https://opencsg.com/aigateway/v1`，模型 `deepseek-v4.1-flash-1017`）与你自己的 `OPENCSG_API_KEY`（环境变量或系统凭据管理器保存，严禁写入仓库）

4. **本机语义增强（可选）**
   - 安装 Ollama 与 `qwen3-embedding:0.6b` 后可按项目开启向量混合检索；未安装时自动回退关键词检索，不影响主功能。

## 核心亮点

- **多 Agent 协作总览**：一屏看清所有 AI 的状态（主力 / 交接 / 已同步 / 待命）、工作目录、最新停点与历史对话。
- **8 工具零依赖 MCP 仓库**：基于 `node:sqlite`，支持 `get_handoff`、`get_context`、`get_constraints`、`get_related`、`search_evidence`、`save_checkpoint`、`propose_memory`、`list_projects`。
- **纯 2D 记忆画布（浅 / 深双主题）**：按主题分区、红线锁定防 AI 误改、点击卡片直达原话、按项目独立撤销/重做。
- **三级整理管道严控成本**：L1 本地零成本过滤 → L2 Agent 存停点顺带提炼 → L3 满 8 张预览确认后再调用 OpenCSG 平台模型。
- **真机实测指标**：
  - 跨 AI 接手包压降 **97.77%**（`55,294 → 1,231 Token`）
  - 3 组核心冲突复核场景检出率 **100%**、误报 **0**
  - 4 进程并发写入 **600 / 600** 零丢失
  - RC3 自动化发布验收 **41 / 41** 全绿

## 从源码构建

```powershell
cd app/frontend
npm.cmd ci
npm.cmd run build:web
npm.cmd run desktop
```

## 文档与参赛材料

- [产品介绍与参赛说明文档](submission/02-产品介绍与参赛说明文档.md)
- [报名项目简述（300–500 字）](submission/01-报名项目简述（300-500字）.md)
- [Windows 本地版使用与验证](docs/Windows本地版.md)
- [多 Agent 共享仓库与 MCP 接入](docs/多Agent共享仓库与MCP接入.md)
- [RC3 功能与界面复核](docs/RC3功能与界面复核.md)

## 开源许可与合规说明

- 仓库代码、截图与调用日志已完成脱敏处理，不含任何真实密钥、数据库文件或个人隐私路径。
- 第三方组件：Electron（MIT）、Vite（MIT）、Node.js `node:sqlite`（MIT）、Ollama + `qwen3-embedding:0.6b`（Apache-2.0）。
- 模型接入：开放盐城 OPC 社区平台 / OpenCSG（`deepseek-v4.1-flash-1017`）。
