# ThreadMind（思绪）开发踩坑与解决记录

## 2026-12-19 · Agent 模块卡片扁平化与 CSS 优先级冲突（0.4.1 → 0.4.2）

- **问题现象**：
  `0.4.1` 重构为左侧导航栏 + 右侧 4 个独立界面后，用户反馈不同 Agent 之间仍然不够模块化、缺少清晰的边界和距离。实际排查发现，`<button class="agent-card">`、`.rail-item`、`.status-row button` 等模块按钮被全局样式压扁成透明无边框按钮，卡片圆角、边框、阴影和内部纵向分层都没有正常生效。
- **根因**：
  1. `src/canvas/canvas.css` 第 49 行定义了 `#tm-shop button`（CSS 优先级 `1,0,1`，强制 `display: inline-flex; border: none; background: transparent; white-space: nowrap;`）。
  2. `src/canvas/hub.css` 在 `board.js` 中的导入顺序早于 `web.css`/`inline.css`，且选择器未加 `#tm-shop` 前缀（优先级仅 `0,1,0`），导致几乎所有按钮型模块卡片的样式都被覆盖。
- **解决方法**：
  1. 在 `src/canvas/board.js` 中把 `import './hub.css'` 移至 `import './inline.css'` 之后，确保模块化工作台样式最后加载。
  2. 全量重写 `src/canvas/hub.css`，所有选择器统一加 `#tm-shop` 前缀，并为 `button.agent-card`、侧栏 `button.rail-agent`、状态胶囊及分段子标签显式覆盖布局、边框、背景、圆角与 hover 态。
  3. 同步增强 `src/canvas/hub-view.js` 的模块化结构：每个 Agent 卡片采用独立「气泡舱」分层（圆形头像 + 状态胶囊 + 独立浅底色「当前停点」内舱 + 底部元信息胶囊），网格间距扩至 `28px`，并通过 4 种状态颜色描边与柔和外光晕区分 Agent 活跃度。
  4. 新增离屏 Electron 截图核验（使用独立临时 `userData` 目录，不触碰正式 `%APPDATA%\ThreadMind\memory.db`），实拍确认 `0.4.2` 视觉效果清晰美观。
- **心得**：
  在原生 HTML/CSS 多模块共存的项目里，凡是遇到全局元素选择器（如 `#app button`），后续新增的模块化样式文件必须统一提高作用域前缀（并放在导入顺序末尾），否则肉眼看起来“写了样式却没生效”，非常容易误判为视觉设计问题。重要 UI 改动后用离屏实机截图核验一次，比只跑 `jsdom` 断言更能第一时间发现真实渲染问题。

## 2026-12-19 · 侧边栏盖住弹窗抽屉导致两窗口重叠（0.4.3 → 0.4.4）

- **问题现象**：
  打开左上角「切换项目」或左下角 `≡ 历史记录与设置` 时，弹窗抽屉与左侧导航栏重叠，设置项被左侧栏遮挡压住。
- **根因**：
  `src/canvas/hub.css` 中 `#tm-rail` 的 `z-index` 为 `15`，高于 `src/canvas/canvas.css` 中弹窗遮罩层 `#tm-shade` 的 `z-index: 12`。
- **解决方法**：
  1. 将 `#tm-shop #tm-rail` 的 `z-index` 降为 `8`，同时调整底边距至 `18px` 避免底部按钮裁边。
  2. 将 `#tm-shop #tm-shade` 的 `z-index` 提升为 `30` 并增加柔和毛玻璃遮罩，`#tm-toast` 提升为 `35`；同时收紧 `#tm-shade.project #tm-dialog` 的高度与圆角。
  3. 净化左上角「切换项目」弹窗，仅保留项目切换列表与新建项目，将 6 项项目管理功能归位至 `≡ 历史记录与设置` 抽屉的「当前项目管理」分组。
  4. 将易混淆的「同步本机会话」统一更名为 `＋ 导入历史对话`，并从「当前接力停点」卡片中移除。
- **心得**：
  新增常驻侧栏/顶栏时要预先规划全局 `z-index` 层级表（常驻导航 < 遮罩弹窗 < Toast 提示），避免局部写死较大层级后悄悄压住原有模态框。

## 2026-12-19 · 升级发布包后 MCP 频繁提示「路径待更新」（0.4.5 → 0.4.6）

- **问题现象**：
  每次打包新版（文件夹名带时间戳），打开新版思绪后会提示 Codex/Antigravity 中的 MCP「路径待更新」。
- **根因**：
  `desktop/main.cjs` 之前直接把发布包内带时间戳的 `resources/app/server/mcp-server.mjs` 写入外部 Agent 配置，升级版本或移动文件夹都会导致路径不一致。
- **解决方法**：
  在 `desktop/mcp-installer.cjs` 中新增 `syncStableMcpScript(sourceScript, targetDir)`，每次启动时自动将最新脚本同步到与数据库同目录的永久固定路径 `%APPDATA%\ThreadMind\mcp-server.mjs`，所有 Agent 配置统一指向该固定路径。
- **心得**：
  凡是被外部软件长期引用的本地服务脚本，必须部署在固定的用户数据目录并随启动静默更新，绝不能直接暴露带版本号或时间戳的安装包内部路径。

## 2026-12-19 · 自定义 `CODEX_HOME` 导致 MCP 写错目录与漏扫最新对话（0.4.6 → 0.4.7）

- **问题现象**：
  Antigravity 已将固定路径 MCP 写入 `C:\Users\huxin\.codex\config.toml`，但 Codex 在读取第 3 棒交接后主动核查本机环境，指出其真实生效的 `CODEX_HOME`（`D:\OpenAI\CodexHome\config.toml`）仍未注册 `threadmind` MCP（证据见 `evidence/2026-12-19-cross-agent-handoff/01-codex-cross-agent-audit.png`）。
- **根因**：
  `desktop/mcp-installer.cjs` 与 `desktop/main.cjs` 之前硬编码拼接 `path.join(home, '.codex')`，未优先读取用户环境变量 `process.env.CODEX_HOME`，导致 MCP 配置与历史会话扫描双双落在 C 盘旧目录。
- **解决方法**：
  1. 在 `desktop/mcp-installer.cjs` 新增 `resolveCodexHome(homeDir, explicitCodexHome)`，当使用系统主目录时优先读取 `process.env.CODEX_HOME`，测试场景下传入临时 `homeDir` 时自动保持隔离。
  2. 在 `desktop/main.cjs` 将 `codexRoot` 与 `mcpOpts.codexHome` 统一指向 `resolveCodexHome`，一次性修好 MCP 一键接入与 Codex 历史会话发现（成功发现 `D:\OpenAI\CodexHome` 下 `38` 段历史会话）。
  3. 同步把本机 `D:\OpenAI\CodexHome\config.toml` 与旧路径 `C:\Users\huxin\.codex\config.toml` 全部更新为永久固定路径 `%APPDATA%\ThreadMind\mcp-server.mjs`，并补充 `verify-mcp-installer.mjs` 自定义目录隔离测试。
- **心得**：
  跨 Agent 接力不仅能“省时间、续上下文”，还能形成**双 Agent 互审纠错**——另一个 Agent 的真实环境视角很容易抓出当前 Agent 在默认路径假设下的盲区。适配本地 AI 工具时一定要优先尊重工具自带的环境变量（如 `CODEX_HOME`、`APPDATA`）。
