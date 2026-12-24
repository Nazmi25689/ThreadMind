# Windows 本地版使用与验证（1.0.0-final）

## 启动

- 已打包版：解压整个目录，双击 `ThreadMind.exe`；或双击仓库根目录的 [启动思绪](../启动思绪.cmd) 使用已有开发构建。
- 开发模式：进入 `app/frontend` 执行 `npm.cmd ci` 与 `npm.cmd run desktop`（会先做类型检查并构建 `dist-web`）。需要 Node.js 22.5+（内置 `node:sqlite`）。

## 当前功能

- **协作总览**：气泡模块化界面，显示当前项目已连接的 Agent、状态颜色、工作目录、接力停点、同步对话与沉淀记忆；支持复制接手包、添加/连接 Agent、查看项目进展。
- **3D 粒子球**：纯视觉展示当前项目的想法气泡，不提供对话或 AI 问答。
- **MCP 仓库**：一键接入或卸载本机 Agent 的 MCP 与生命周期钩子，测试 MCP 进程，复制 MCP 配置与接手口令。
- **同步并整理**：只扫描本机已绑定来源与已导入会话，本地过滤并生成候选；自动同步可在项目内开关。
- **核对与资料 / 深度整理**：候选与整理建议先入待核对，由人工确认；深度整理仅做本地规则推演与离线查重，不调用任何模型。
- **主题与基础操作**：左侧栏底部切换深色/浅色主题（随工作区保存）；撤销/重做各最多 20 步；顶部搜索框可搜想法、主题或原话。
- **历史对话导入**：支持 Codex、Antigravity、WorkBuddy 与自定义 Agent。

## 数据与隐私

- 工作区数据库位于 `%APPDATA%\ThreadMind\memory.db`，未加密；备份或迁移前请完全退出程序，并妥善保管文件，不要分享给他人。
- MCP 脚本与钩子脚本部署在 `%APPDATA%\ThreadMind\`；一键接入前会备份原配置为 `*.threadmind.bak`。
- 应用内不接入任何模型或 API 凭据，整理、查重与检索全部在本机完成。
- 本版界面不再提供工作区备份创建入口；如保留有旧版 `.tmbackup`，可退出程序后运行 `ThreadMind.exe --recover`（或打包目录中的「离线恢复.cmd」）按提示恢复，原库与日志会保存在 `%APPDATA%\ThreadMind\backups\offline-*`。

## 验证

在 `app/frontend` 执行：

```powershell
npm.cmd run typecheck
npm.cmd run build:web
npm.cmd run verify:desktop
node scripts/verify-mcp.mjs
node scripts/verify-mcp-installer.mjs
node scripts/verify-hooks.mjs
node scripts/verify-codex.mjs
node scripts/verify-workbuddy.mjs
```

`npm.cmd run verify:desktop` 会使用隔离的临时目录与隐藏窗口，验证 SQLite 关闭重开、搜索、协作总览、3D 粒子球、主题切换、MCP 写入后实时刷新、撤销重做及多项目同步。也可设置环境变量 `THREADMIND_UI_AUDIT=<目录>` 输出各界面在 1280/960/1440 宽度下的截图用于人工复核。
