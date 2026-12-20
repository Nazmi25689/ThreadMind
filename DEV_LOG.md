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

## 2026-12-19 · 现行共识混入环境注入、状态名不一致与 MCP 模糊串写（0.4.7 → 0.5.0）

- **问题现象**：
  Codex 原生读取 `0.4.7` 交接并核查真实数据后发现三个严重可信度问题：
  1. `现行共识` 混入了 Codex 注入的 `# AGENTS.md instructions`、会话入口卡、旧候选和无状态旧卡；`type: '约束'` 直接升为红线（甚至已否决/未确认的约束也进了红线）。
  2. MCP 写入的卡片状态是 `待核对`，但桌面端收件箱 `reviewInbox()` 只查 `待确认`，导致 MCP 提议在桌面收件箱里完全看不见。
  3. `findProject()` 在 MCP 写操作时回退模糊匹配和默认激活项目，重名或相似项目名存在串项目误写风险。
- **根因**：
  1. `server/mcp-server.mjs` 与 `src/canvas/agent-import.js` 之前用排除法算共识，且把内容保护标记（`locked`）与内容状态（`state`）混在一起判断。
  2. 前后端各自维护了一套分类与状态字符串，缺少双端一致性回归测试。
  3. `codex.cjs` 的 `parseRollout()` 未过滤 Codex 注入的系统/环境包装消息（如 `# AGENTS.md instructions`、`<environment_context>`）。
- **解决方法**：
  1. 在 `src/canvas/memory.js` 和独立的 `server/mcp-server.mjs` 中统一 `normalizeCardState`、`isEnvInjectionText`、`isSourceOnlyCard`、`classifyCard`、`classifyCards` 规则（因 `mcp-server.mjs` 独立部署到 `%APPDATA%\ThreadMind\`，保持零相对依赖并在 `verify-mcp.mjs` 中加双端一致性断言）。
  2. 彻底解耦 `locked` 与 `state`：会话入口和环境注入仅作来源；`已否决/暂缓/已替代` 归历史（即使锁定也不升红线）；`待确认/探索中` 与 `待核对` 统一进待确认；无状态旧卡归旧卡待复核；仅明确确认的有效决定进共识，明确锁定且有效的进红线。
  3. MCP 写操作启用严格 `resolveProject({ strict: true })`，缺失/模糊/重名项目一律拒写并返回候选列表；提议支持自动去重并统一写入 `待确认`。
  4. 桌面端收件箱统一展示 `pending + review`，支持一键「确认 / 驳回」与撤销/重做持久化；同步完成项目级 `AGENTS.md` 自动规则管理（仅对当前目录生效，零全局污染）。
- **心得**：
  记忆系统的价值不在于“存得多”，而在于“每一条分类都可信”。凡是涉及 AI 交接的数据桶，宁可让无状态旧卡进入待复核，也绝不能用排除法默默塞进共识或红线；跨进程独立部署的脚本只要与前端共享业务规则，就必须用自动化一致性测试锁死。

## 2026-12-19 · Codex `session_meta` 超过 16KB 截断导致 38 个会话全成「未关联目录」（0.4.7 → 0.5.0）

- **问题现象**：
  在 `D:\OpenAI\CodexHome` 中发现的 38 个真实历史会话，全部被归类在 `未关联目录` 下，无法按真实项目目录分组或做目录级增量监听。
- **根因**：
  `desktop/codex.cjs` 的 `readMeta()` 之前只读取文件前 `16384` 字节（16KB）。新版 Codex 在 `session_meta` 第一行里内嵌了超长 `base_instructions`，JSON 字符串超过 16KB 被截断导致 `JSON.parse` 失败，进而丢失了 `cwd` 字段。
- **解决方法**：
  将 `readMeta()` 改为按换行符分块读取首行（上限 512KB），并增加针对 `id`/`cwd`/`timestamp` 的正则兜底解析。修复后本机全部 38 个真实会话立即准确归入 `ocps盐城比赛 (18)`、`trae (9)`、`Antigravity (2)` 等真实项目目录。
- **心得**：
  解析外部工具 JSONL 日志时，绝不能假设首行元数据一定是固定小尺寸；尤其是内嵌系统提示词的模型会话日志，读取首行应以换行符为界并设合理上限 + 关键字段兜底。

## 2026-12-19 · 绑定来源增量采集与「失败可续」游标（0.5.0 → 0.6.0）

- **设计要点**：
  1. 在 `desktop/codex.cjs` 和 `desktop/antigravity.cjs` 新增 `readBound()`，只扫描本项目明确绑定的工作区目录与已导入会话 ID，绝不全局扫描其他项目。
  2. 新增纯逻辑引擎 `src/canvas/incremental-sync.js`，`runIncrementalSync()` 对追加的 3 条消息仅把增量 3 条送去整理，并仅在该批整理**成功去重入库（`state: '待确认'`、`locked: false`）后**才推进 `project.organized[k]` 游标；一旦 API 超时或失败，游标停留在原位并记录 `lastError`，下次同步自动精准续跑未完成片段。
  3. 桌面端协作总览新增可开关的「增量采集与整理」控制条（默认关闭，支持随时手动点「立即增量同步」）。
- **心得**：
  自动化最怕两件事：一是把噪音和失败吞掉导致静默漏消息，二是每次重跑全量浪费 token。先用 `0.5.0` 把滤网和分类桶修好，再用 `0.6.0` 做「默认关、仅绑本项目、游标按批提交、失败可续」的增量管道，才是真正敢长期开启的自动化。

## 2026-12-20 · 自动实时同步三大隐患排查与记忆画布跨对话子分支开发

- **问题现象**：
  1. 跨 Agent 记忆共享：本机 `%APPDATA%\ThreadMind\mcp-server.mjs` 已更新为 `0.7.1`（8 个工具），但当前 Antigravity 会话挂载的旧 MCP 常驻进程仍只暴露早期 5 个工具；且旧版 `store.write()` 没有乐观并发指纹校验，外部 MCP 写入后如果桌面端同时触发保存，存在静默覆盖风险。
  2. 对话自动增量采集：`盐城比赛` 项目中 `syncConfig` 默认关闭，且仅绑了精确路径 `.../ocps盐城比赛/ThreadMind`，漏掉了父目录 `ocps盐城比赛`（21 段 Codex 会话、1 段 Antigravity 会话）和 `Antigravity/opc`（5 段 Antigravity 会话）；同时开启自动同步后要干等 60 秒才跑第一轮，静默无变化时仍会重写整个 `workspace` 行。
  3. 画布自动刷新：原版仅依赖 3.5s 轮询和窗口聚焦刷新，外部 MCP 写入时没有 `fs.watch` 主动推送；且刷新时只保留了 `screen`/`agentId`/`agentTab`，会丢失画布缩放、平移、折叠、选中卡片和板块视角。
- **根因**：
  1. MCP 进程按启动时脚本驻留内存，升级固定路径脚本后需要刷新/重启 Agent 才会加载新工具清单。
  2. `desktop/codex.cjs` 与 `desktop/antigravity.cjs` 的 `readBound()` 只做目录精确相等比较，不支持子目录匹配，也没有 `extraWorkspaces` 多目录合并机制。
  3. `desktop/store.cjs` 缺少事务内指纹校验，`desktop/main.cjs` 未监听 SQLite 文件变化推送给渲染进程。
- **解决方法**：
  1. **防覆盖乐观锁**：在 `desktop/store.cjs` 的 `BEGIN IMMEDIATE` 事务内校验 `expectedFp`，不一致抛出 `TM_CONFLICT`；`desktop/main.cjs` 返回 `'conflict'`；`board.js` 收到后拒绝覆盖并立即拉取最新外部写入。
  2. **子目录与多工作区采集**：`codex.cjs` / `antigravity.cjs` 支持精确或子目录匹配（严格拒绝父目录与同前缀无关目录）；`incremental-sync.js` 新增 `extraWorkspaces` 和 `lastMatchedCount`；开启自动同步时立即触发首轮扫描，并避免静默无变化时重复写盘。
  3. **实时推送与视角保留**：`desktop/main.cjs` 新增 `fs.watch`（200ms 防抖）推送 `tm:externalChange` 并妥善在重开/退出时关闭句柄；`board.js` 增加 `pendingExternalSync` 弹窗/输入后延迟补偿，刷新时完整保留 `z/x/y/folded/id/topic/query/search/panel/detail` 视角；同步修正 `hub-view.js` 容易误解的文案。
  4. **记忆画布跨对话子分支**：新增纯逻辑模块 `src/canvas/canvas-branches.js`，支持本地确定性发现板块子分支、汇总跨对话/跨 Agent 多来源与独立进度（已完成/已确认/待确认/锁定/历史），锁定卡绝不被自动提案修改；画布顶栏新增「发现分支」预览应用弹窗，点击板块节点打开「子分支与独立进度」右侧抽屉，卡片编辑器支持手动指定/清空 `card.branch`。
- **验证结果**：
  - `npm run typecheck`、13 项单元/专项验证脚本（含新增 `verify-realtime-sync.mjs` 与 `verify-canvas-branches.mjs`）全部通过。
  - `npm run verify:desktop`（含 `build:web` + Electron 真机自测）全部通过，验证了外部 MCP 写入 → `fs.watch` 推送 → 画布自动刷新保留 120% 缩放视角，以及子分支弹窗与板块抽屉正常渲染，且临时目录自动清理。
- **心得**：
  多 Agent 本地协作要同时做好两道防线：一道是**写入时的事务级指纹防覆盖**（不能靠人肉避免并发），一道是**读取时的主动监听 + 完整视角保留**（让自动同步真正“无感而不丢现场”）。对于自动采集范围，默认关闭、精确/子目录隔离、可视化显示已绑目录和匹配段数，才能让用户放心长期开启。

## 2026-12-20 · 「一键整理 · 用 AI 整理本批卡片」整批报错（未确认目标降级与报错透出）

- **问题现象**：
  在「盐城比赛」画布点击「一键整理 → 用 AI 整理本批卡片」时，界面提示「AI 请求失败或建议无效。保留现有结果，未更新检查进度。」（未更新游标，未损坏数据）。
- **根因**：
  1. `盐城比赛` 当前批次 16 张卡片全部处于 `confirmed: false`（`未标记` / `待核对` / `待确认`）。`server/deep.mjs` 直接用严格版 `validateProposals()` 校验模型原始输出，模型只要返回哪怕 1 条 `重复` 或 `替代` 建议，就会因 `!b.confirmed` 整批抛错。
  2. `maxTokens` 仅 `2400`，16 张卡时存在 JSON 输出截断风险，且没有受控重试；`extractJson()` 在空响应或附带说明文字时容易解析失败。
  3. 前端 `board.js` 吞掉了具体 `err.message`，只显示笼统的「AI 请求失败或建议无效」。
- **解决方法**：
  1. 保留 `validateProposals()` 的严格语义用于 `applyReview()` 兜底；在 `server/deep.mjs` 新增 `sanitizeModelProposals()` 逐条清洗模型原始输出：不合规/锁定卡改写/同主题归类安全过滤（计入 `filteredCount`），`重复`/`替代` 目标未确认或已锁定时安全降级为仅连线的 `补充`（计入 `downgradedCount`），并注明原因。
  2. `deepReview()` 提升 `maxTokens` 至 `4096`，在提示词中明确禁止未确认卡片作为 `重复`/`替代` 目标，并在 JSON 解析失败时执行 1 次精简受控重试。
  3. 优化 `server/ai-middleware.mjs` 的 `extractJson()`（空返回明确报错、优先提取 fenced JSON 代码块）并透出 `filteredCount` / `downgradedCount`。
  4. 优化 `src/canvas/board.js` 状态栏提示：成功时显示自动降级/过滤条数，失败时区分 401/403 密钥错误、超时与具体原因。
- **验证结果**：
  - `npm run typecheck` 通过。
  - `node scripts/verify-tiers.mjs` 新增全未确认批次 + 重试 + 过滤/降级回归断言全部通过。
  - `npm run verify:desktop`（含 `build:web` + Electron 真机自测）全部通过。
- **心得**：
  针对 AI 建议输出，应该把**严格红线校验放在“最终入库应用层”**，而在**“模型原始响应层”**做逐条清洗、安全降级与受控重试；既绝不放过越权操作，也不因为模型 1 条小偏差就把整批好结果全盘丢掉。同时前端报错一定要给出真实可定位的原因。


## 2026-12-20 · 暖灰深色主题切换不同步（全模块 `light-dark()` 令牌化与瞬时切换）

- **问题现象**：
  在「历史记录与设置」中切换到「暖灰深色」后，记忆画布区域正常变暗，但左侧导航栏仍然停留在浅米白背景；排查其他模块后发现协作总览、Agent 详情、MCP 仓库以及历史设置抽屉的部分颜色均存在不同步或对比度不足的问题。
- **根因**：
  1. `src/canvas/hub.css` 中新增的模块化界面（左侧栏、协作总览、Agent 详情、MCP 仓库、窄屏媒体查询）大量写死了浅色 hex/rgba（如 `#fffdf9`、`#ffffff`、`#272c29`、`#e3dfd2`、`#3d6d5c` 等），未跟随 `canvas.css` 的 `light-dark(...)` 变量体系。
  2. 历史记录与设置抽屉（`#tm-shade.drawer #tm-dialog`）引用了未定义的 `var(--bg)`，导致抽屉底色退回 `var(--paper)`、失去与模块卡片的层级分隔；`.menu-quick-tile.is-pending .menu-kpi`（`#9c5609`）和 `.menu-pill.is-safe`（`#1e6b4f`）写死深字，在深色模式下对比度偏低。
  3. `src/canvas/inline.css` 中 `#tm-review article` 写死了 `#80808040` 与 `#476e62`。
  4. `board.js` 之前只给 `#tm-shop` 设置 `colorScheme`，未同步 `document.documentElement.style.colorScheme` 与 Electron 的 `nativeTheme.themeSource`，导致滚动条与系统窗口外观不同步。
  5. 带 `transition: background 0.15s` 的按钮（如 `.rail-quick-btn`）在动态切换 `color-scheme` 时会产生过渡滞后，且在隐藏窗口自测时过渡帧停在 `t = 0` 的浅色值。
- **解决方法**：
  1. 在 `src/canvas/hub.css` 顶部建立 `#tm-shop` 自适应语义令牌（全部使用 `light-dark(...)` 或引用 `var(--...)`），完整替换左侧栏、协作总览、Agent 详情、MCP 仓库、状态徽章/卡片渐变及窄屏规则中的全部硬编码浅色；保留画布 5 类想法状态标签、区域柔和底色和深度整理动作标签的高对比度配色不变。
  2. 将抽屉底色修正为 `var(--base)`，同步修复 `.is-pending` 与 `.is-safe` 的深色对比度；将 `inline.css` 的 `#tm-review article` 改为 `var(--line)` 与 `var(--sage)`。
  3. 在 `desktop/main.cjs` 与 `desktop/preload.cjs` 增加 `tm:theme` IPC 同步 `nativeTheme.themeSource`；在 `src/canvas/board.js` 同步 `document.documentElement.style.colorScheme`、`root.dataset.theme` 与 `desktop.setTheme`。
  4. 新增 `.tm-theme-sync` 瞬时刷新机制，在主题切换瞬间临时关闭 CSS transition 并强制重排，消除按钮变色滞后。
  5. 在 `desktop/verify.cjs` 新增全模块深浅主题同步回归测试（覆盖左侧栏、协作总览、Agent 详情、MCP 仓库、设置抽屉及底色分层、记忆画布，以及切回浅色后的恢复校验，并兼容渐变背景与 `color(srgb ...)` 格式）。
- **验证结果**：
  - `npm run typecheck` 通过。
  - `src/canvas/hub.css` 正则复查无残留硬编码浅色（仅保留令牌块、`light-dark(...)` 与高对比度标签色）。
  - `npm run verify:desktop`（含 `build:web` + Electron 真机自测）全部通过，输出 `Dark/light theme sync across rail, hub, agent, MCP, drawer and canvas OK`。
- **心得**：
  只要主题采用 CSS `light-dark()` + `color-scheme` 驱动，新增业务模块必须从第一天起全部引用语义变量，绝不能直接抄浅色色值；同时在主题切换瞬间临时禁用 transition，既能让用户觉得切换干脆利落，也能避免测试或慢帧设备读到过渡中间态。
