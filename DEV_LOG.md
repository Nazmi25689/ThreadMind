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

## 2026-12-20 · MCP 0.7.2 接手包与按需补读

画布虽然已分组，旧 MCP 仍逐条输出待确认卡片和历史摘要。新版默认先保留红线与共识，再提供至多 8 条待核对索引、最近 3 棒摘要及分类计数。与锁定卡同名的冲突优先。自动摘录保留在本地。未改数据库结构或写入流程。

### 同一快照的只读对照

使用本机旧版备份和部署后的新版读取同一 SQLite 只读事务中的「盐城比赛」。仅统计 get_handoff 返回的文本正文。字符按 Unicode 码点，Token 用本机 tiktoken 的 o200k_base 编码计算。项目持续同步，其他时点的读数可能不同。

| 指标 | 旧版 | 新版 | 降幅 |
|---|---:|---:|---:|
| 字符 | 88,651 | 1,927 | 97.83% |
| 正文 Token | 55,294 | 1,231 | 97.77% |

这组数据不含系统提示、工具定义、缓存和后续补读，不能推算订阅额度的降幅。该快照有 567 条自动摘录、23 条重点待核对、10 条探索与旧卡、2 条历史记录，另有 29 条来源入口。全量交接覆盖 602 个非来源卡片 ID。在内存副本中逐个按 ID 还原，602 张卡片与原始对象逐项相等。真实项目当时无红线和共识，关键项验证使用独立构造的测试数据。

### 补读与回归

- 红线或共识超限时用 threadmind_get_handoff 的 criticalOnly=true，按 nextOffset 传入 offset，拼接 chunk。全量交接可显式传 full=true。
- threadmind_get_related 传 project、cardId 和 detail=true，按同样方式拼接 chunk 后解析 JSON。来源入口与环境注入保持原有隔离规则。
- get_context、get_constraints、get_related 的常规结果读取 page.nextOffset。search_evidence 和 list_projects 的分页结果查看顶层 nextOffset。分页期间如有并发更新应重新查询并用 ID 核对。
- 在 app/frontend 运行 node scripts/verify-mcp-budget.mjs 验证只读、冲突优先、超长约束和分页还原。此次 25 个 verify 脚本分别通过，含本地模型、网页与桌面测试。Web 构建通过。
- 已连接的客户端需要重新连接 MCP 才能加载新脚本。初始化版本为 0.7.2。旧安装包重新配置 MCP 时可能覆盖本机脚本。

## 2026-12-20 · MCP 0.7.3 任务召回与补读

get_context 在本地对任务词做同义词和领域词扩展，按命中位置、词频、卡片类型和状态排序。相同自动摘录降低排序，仍可分页找到。按直接关系查一跳，冲突和替代关系提示核对。未接入向量服务或外部模型。

未指定 limit 时，简单文字修改取 3 条，普通任务 6 条，涉及架构、隐私、迁移等的任务 10 条。约束优先，实际页长仍受总预算限制。coverage.direct 为直接命中候选数，shown 为本页匹配数，otherCandidates 为本页以外的匹配数。followUp 最多列出 3 条建议及原因。依赖节选或有冲突时用 threadmind_get_related 传 cardId 和 detail=true，按 nextOffset 补读。无匹配或仅间接匹配时换词或查原话。未确认内容不能当作决定。

### 只读对照

从盐城比赛项目已有卡片选定参考项，每题指定一张卡，另写任务问法。32 题用于调优，另 12 题在排序调优后编写。比较同一事务中 0.7.2 与 0.7.3 返回的 matches 是否出现指定 ID。Token 为 o200k_base 对单次工具正文的均值，不计后续补读、工具定义和订阅额度。每组分别在同一快照对照。

| 设置 | 旧版首批命中 | 新版首批命中 | 旧版平均 Token | 新版平均 Token |
|---|---:|---:|---:|---:|
| 默认，32 题 | 17/32 | 30/32 | 1558 | 982 |
| 默认，另 12 题 | 3/12 | 8/12 | 1526 | 957 |
| 固定 8 条，32 题 | 17/32 | 31/32 | 1272 | 1239 |
| 固定 8 条，另 12 题 | 2/12 | 8/12 | 1238 | 1163 |

另 12 题中，默认仍漏掉当前项目新增记录、主视图连续对话、区域色块含义和多平台接力案例。指定卡未出现时可能命中其他相关卡。本测试不能代表所有必要知识的召回率、无关结果比例或实际任务成功率。测试库中另验证了隐私约束、冲突、历史关系、二跳隔离、工作台偏好及无命中提示。

在 app/frontend 运行 node scripts/benchmark-task-recall.mjs <旧版脚本路径> --default 复核默认策略，去掉 --default 固定取 8 条。默认只打印统计。--pipe-text 仅供本地分词器使用，含真实返回内容，不可公开。node scripts/verify-task-coverage.mjs 使用内存测试库。此次运行 22 个非模型 MJS 验证脚本，全部通过。

## 2026-12-20 · MCP 0.7.4 本地向量混合检索

仅改动 MCP 的 threadmind_get_context。优先处理有效约束，在关键词、一跳关系的基础上，用本地 qwen3-embedding:0.6b 对任务与卡片标题和摘要节选进行向量匹配。默认不启用新项目。本机盐城比赛项目已启用，semantic=false 可单次禁用，semantic=true 可单次请求。retrieval 为 local-hybrid 表示已执行混合检索，lexical-fallback 表示本地嵌入不可用。lexicalAlternatives 保留最多 3 个被挤出排序前列的关键词候选标题和 ID，按需调用 get_related 补读。

模型约 639 MB，安装时联网下载。检索只调用本机 127.0.0.1:11434，不重定向。项目开关为与 memory.db 同目录的 semantic-projects.json，projects 数组填项目 ID，无 ID 时使用唯一完整名称。移除该项可关闭默认混合检索。semantic-cache 目录按模型摘要与项目标识区分，记录为内容哈希与浮点向量，属于未加密的敏感衍生数据，不纳入参赛包。删除项目或停用后旧缓存文件不会自动清理。刷新索引时重用未变更内容，移除已删除记录。未索引原始对话全文、附件或来源入口。已打开的客户端需要重连 MCP。

### 只读对照与局限

以 0.7.3 备份为基线运行 scripts/benchmark-task-recall.mjs，传旧版文件路径及 --default --semantic。复用之前的 44 道题迭代，非新的盲测。每题仅指定一张目标卡，单次默认返回首批。Token 取 o200k_base 编码结果，未含本地嵌入计算和后续补读。

| 样本 | 首位命中 | 前三命中 | 首批正文命中 | 平均正文 Token |
|---|---:|---:|---:|---:|
| 32 题 | 21 → 25 | 29 → 30 | 30 → 30 | 982 → 1018 |
| 另 12 题 | 3 → 7 | 7 → 8 | 8 → 9 | 957 → 1038 |

共 39/44 首批正文命中，另 2 题在关键词备选索引找到指定卡。仍有 3 题没找到指定卡，涉及 MCP 重连、区域色块解释及多平台接力。不能据此推断完整信息召回率。首次建索引约 16 秒，缓存后新进程样例 230 毫秒（模型已热），本机运行中查询中位数约 140 毫秒。验证 23 个非模型 MJS 脚本及部署后的 stdio 连接。脚本仅在本地部署，未重打桌面发行包。

### 后续验收

优先评估多条必读约束与历史冲突，核实 Agent 实际补读及最终执行情况。再补独立任务集、无关命中率、整轮 Token 和时间对照。产品化仍需项目开关界面、索引清理、打包升级验证和陌生用户 10 分钟接手演练。

## 2026-12-20 · 0.8.0 Windows 预览版

- 0.7.5 在任务检索里自动补读至多 2 张关键卡片，正文在 supplements。超长内容留在 coverage.remaining，继续用 get_related 的 detail 与 offset 核对。只读取卡片，原话需按需查询。默认回复上限 6000 字符，显式 full 除外。
- 0.7.6 同类型、主题、状态、来源、锁定状态和正文均相同的重复候选降低排序。相同标题不同内容、锁定冲突、已有替代和冲突边可在健康面板核对。保留所有原卡、引用与历史，无自动合并或删除。
- 0.7.7 任务检索首批附 receipt。只有仍持有该首批完整上下文，且项目、任务和选项不变时，才可将其作为 since 并传 inherited=true。缺失、超期、不匹配时走普通读取。锁定、历史、共识及风险项保留，leftPage 表示已退出首批，不能据此判定删除。未启用自动继承。最近 512 份凭据有效期 7 天。
- 0.8.0 从历史记录与设置进入记忆健康与用量，支持项目语义检索开关、核对分组、近 7 天读取量与近期明细。小型统计库 recall-history.db 独立于 memory.db，存储估算指标、凭据、卡片 ID 和摘要指纹，无原文。按 ASCII 字符数除以 3 加其他字符数乘 0.85 估算，非账单。增量节省为同次普通响应与实际响应估算差。面板不自动标注正确率。

### 发布验收

运行 scripts/verify-release.ps1 -AntigravityProject opc -OllamaPort 11434 -Package，Web 构建与 28 个脚本通过，无跳过。打包后 Electron 独立自测通过，核对桌面包与本机 MCP 哈希一致，检查 ZIP 不含个人库、向量索引、原始对话和项目配置。保留旧发行包。发行文件为 releases/ThreadMind-win-x64-20261220-231946.zip。

在同一只读项目快照运行 scripts/benchmark-task-recall.mjs <0.7.4 备份> --default --compare-080。44 道既有任务，指定单张目标卡，按本地 o200k_base 测量返回正文。旧版平均 1023 Token，新版普通首批 1078，模拟同任务完整继承且无变更时 638。新旧首批正文均命中 39/44。新版首批自动补读 7 张次。重复读取省略 176 张次。首次成本上升约 5.3%，重复读取比新版首批减少约 40.8%。未包含工具定义、模型输出、后续原文核查和缓存折扣，不能换算为订阅节省。

部署后两次真实 MCP 进程验证为健康面板最初两条读取记录。首批 6 张，下一进程传凭据后保留 2 张、省略 4 张。客户端仍需重新连接。未修改用户项目的保存格式。下一阶段需验证全新任务、多条必要信息、真实 Agent 自动补读执行与任务质量。

## 2026-12-20 · 桌面端 0.8.1 简洁首页

新开桌面窗口默认显示协作总览。首页保留当前项目进展、下一步、需要决定的事项和同步失败提示。没有需要处理的事项时隐藏提醒。协作详情、同步设置和资料默认折叠，自动同步成功不弹通知。项目记录可按需展开调整状态，历史原文和自动摘录仍可查阅。

按明确请求、锁定内容差异和未失效的冲突关系筛选，不因卡片标为待确认而要求用户逐条操作。自动摘录只在关联冲突时进入提醒。判断基于本地规则，没有自动确认、合并或删除。真实项目只读检查覆盖 600 条候选，0 项提醒、33 条项目记录、567 条摘录。筛选可能漏掉隐含请求，可从核对与资料查看。

修复转述旧请求误报、无关历史进度出现在首页、折叠区布局及状态调整入口。29 个验证脚本通过，另验收打包后桌面程序。发行包 ThreadMind-win-x64-20261220-233926.zip。沿用 MCP 0.8.0。

## 2026-12-21 · 记忆召回排序优化（本机更新）

补充颜色含义、跨平台案例、交接摘要和部分失败等表达。降低泛词权重，按完整 ASCII 标识符匹配工具名，优先展示工具名与操作相邻的记录。首批数量、状态分类、锁定约束和返回预算沿用原规则。

在同一份盐城比赛数据库副本上，用 benchmark-task-recall.mjs 对照变更前的 MCP 脚本，参数为 --default --compare-080。44 题首位命中 32 → 33，前三位 38 → 42，首批 39 → 44。调优时看过这些题的漏检结果。另用 --paraphrases 跑 8 道同目标改写题，首批 7 → 8。两组都以指定单张卡为准，未评估完整约束覆盖率或最终执行正确性。

verify-task-coverage、recall、semantic、mcp-budget、mcp、task-tree、080、cross-agent 通过。本机稳定 MCP 路径及当前解压桌面版内置脚本已同步，新 stdio 进程在副本上命中跨平台案例。旧连接需重连，未更新 ZIP。

## 2026-12-21 · 多约束、冲突与重复检索（本机更新）

锁定约束直接命中或语义召回后补查一跳冲突、矛盾、取代、替代和否决关系。高优先级卡片带 reviewRequired 标记，继承上下文时仍保留。翻页时跳过前页已读提醒，7 条冲突的测试由反复提示前 3 条改为逐页覆盖 7 条。混合排序后将相同待确认卡副本排在其他候选之后，保留 ID、原话和状态。

固定快照上原 44 题及改写 8 题首批均命中。气象观测结果、火星土壤包含哪些矿物、水稻育种问题、珊瑚白化问题、远洋鲸类普查结果这 5 个无关查询的候选数从 20、6、76、76、20 降至全零。这些是调优样例，不能推断整体准确率。

运行 node scripts/verify-recall-reliability.mjs --local-model，将合成的检索结果送入本机问答接口。Qwen3.5 4B 在同一票据题的 3 种选项顺序下均选对，并引用离线、七天上限和 CSV 三项有效约束。尚未验证开放式实际执行。含新增脚本在内的 12 项回归通过。已备份并更新本机 MCP 与解压版内置脚本，独立 stdio 进程在副本上验证正反例。未重打 ZIP。

## 2026-12-21 · 并发写入、异常恢复与开放式任务验证

4 个进程向同一临时库提交不同子任务，每次附一张有出处的卡。修改前一次实验只保留 28/60 个任务，无法据此推断真实库发生过哪些丢失。MCP 保存停点和提议记忆现在先取得写锁，再读取、修改并提交同一份工作区。桌面端读取内容和来源时使用同一快照，按实际读写的内容计算版本标记，空库初始化也检查并发冲突。

在 app/frontend 运行 node scripts/verify-storage-recovery.mjs --stress，600 次写入保留 600 个任务、600 张卡和 600 份原文。历史交接按既定规则仅留 30 条。另验证锁超时、缺失来源、强制中断未提交事务、写入失败回滚、重启校验与重试。短时压力测试不代表持续数日运行。

node scripts/verify-recall-reliability.mjs --local-model 新增 3 项合成任务。展览通知、发货单和存档规则均包含各自 3 项有效要求，并引用正确依据。桌面自测及 12 项相关回归脚本通过。本机稳定 MCP 与解压版已更新，重启桌面后共享库 quick_check 正常。既有客户端需重连 MCP，未重打发行 ZIP。

## 2026-12-21 · Windows 0.9.5-preview.1

首页项目名下显示自动同步状态、未绑定提示或最近检查时间。点击状态可展开设置并定位控件，刷新时尽量保留键盘焦点，切换项目后收起其他项目的详情。没有历史交接时也能打开进展全文。

运行 scripts/verify-release.ps1 -AntigravityProject opc -OllamaPort 11434 -Package，31 项检查通过且无跳过。发行目录及 ZIP 为 releases/ThreadMind-win-x64-20261221-095004。已通过解压目录的桌面独立测试，核对内置 MCP 与本机脚本一致，检查 ZIP 条目未发现个人数据库、会话文件或语义缓存。旧包保留。切换新版后 quick_check 正常，09:50:55 自动同步新增并整理 1 条。

另运行 node scripts/benchmark-sync-cycles.mjs，按模拟时间执行 10,080 轮，新增和处理各 210 条。7 次模拟整理失败均在下一轮恢复，28 次序列化重载后停点不变。未完成真实连续七天运行观察。

## 2026-12-21 · Windows 0.9.5-preview.2

同步时汇总各平台返回的会话读取错误，保留可读取部分，提示未完成。对明确绑定会话的来源，也提示平台目录不可用。同步设置按本机项目 ID 展示近七个自然日的检查次数、未完成、无匹配与新增条数。计数使用 localStorage，随下一次记录清理过期日期，不保存原文或目录。未完成可包含部分成功，暂缓的轮次不计。

32 项发布检查均通过，打包后桌面自测通过。发行目录及 ZIP 为 releases/ThreadMind-win-x64-20261221-095746。未替换运行中的旧版，未完成真实连续七天观察。

## 2026-12-21 · Windows 0.9.5-preview.3

原话按时间倒序，每四条穿插一张卡。支持 agent、range，默认整行相同的原话合并，full:true 从头检索保留所有出处。未知日期不参与日期筛选。历史数据未迁移。翻页使用 offset，跨页有写入时位置可能改变。

33 项发布检查通过，无跳过。20261221-101336 打包后桌面自测通过。备份并更新本机 MCP，独立 stdio 实测“反重力”在第一页找到 WorkBuddy 会话编号111 的 57、58 行，原来在第七页。按今天和 WorkBuddy 筛选返回两条原话、一张卡。临时只读脚本最初未设置等待，遇到写锁，使用正式程序已有的 5000 毫秒等待后复测通过。当前运行的旧桌面未替换，已连接 MCP 的客户端需重连。

## 2026-12-21 · Windows 0.9.6-preview.1

历史记录与设置底部新增全工作区 .tmbackup 导出及恢复入口。未加密，256 MiB 上限。备份只含已保存的工作区及被引用的原话，校验摘要和结构。恢复前先自动备份已有工作区，核对版本后在同一事务内替换。历史帧一并暂停自动同步。跨电脑文件权限需重新授权。桌面无法打开时的离线修复仍待处理。

真实库只读导出并恢复到临时新库，2 个项目、75 份来源和 20 条撤销记录比对通过，quick_check 正常。上版存储模块写入、新版读取恢复、上版再次读取的副本演练通过。合成数据覆盖里程碑、重做、取消、冲突、损坏和失败回滚。原生文件选择和确认流程使用模拟对话框，桌面自测检查入口。34 项检查通过，无跳过。发行包 20261221-102053 自测通过，已检查 ZIP 条目。未替换运行中的旧版，未在另一台电脑实测，真实七天观察仍待开展。

## 2026-12-21 · Windows 0.9.6-preview.2

新增「离线恢复.cmd」与 --recover，在打开现有库之前单独启动。选择可信备份并确认后，先在新库验证 SQLite 和全部内容，再使用 Windows PowerShell 切换，留存原库及相关日志。修正历史项目沿用内置主题而未写入 topics 时无法备份的问题。

35 项发布检查通过，无跳过。20261221-103002 发行包自测通过，确认 ZIP 带恢复入口。覆盖损坏、缺失、占用、取消及日志留存。真实备份在临时损坏库上恢复并核对 2 个项目、75 份来源、20 条撤销记录。原生对话框使用模拟选择，未切换正在运行的版本，未触碰真实库进行恢复。仍待异机和真实连续运行验收。

## 2026-12-21 · Windows 0.9.6-preview.3

同步设置新增近七天自动完成且匹配来源的天数和本机 CSV 导出。按日保留自动尝试首末时间、最长间隔及自动匹配完成数量，兼容旧统计。35 项检查全部通过，发行包 20261221-103446 桌面自测及 ZIP 检查通过。桌面测试拦截下载读取 CSV，未操作系统保存窗口。旧版 095004 仍在运行，真实七天观察和异机验证未完成。

## 2026-12-21 · Windows 1.0.0-rc.1 全链路代码打磨

- **基线存档**：加固 `.gitignore`（补入 `recall-history.db*`、`semantic-cache/`、`*.tmbackup`），将 `0.9.6-preview.3` 归档为 commit `cc8cb5b`。
- **0.9.7 稳定性、性能与缓存管理**：
  - `server/mcp-server.mjs` 新增 `semanticCacheStats` 与 `clearSemanticCache`，桌面端新增 `tm:clearSemanticCache` IPC；「记忆健康与用量」面板展示衍生向量缓存统计并支持一键清理（仅删 `.vec`/`.tmp`，不动项目记忆与统计库）。
  - `desktop/main.cjs` 接入 `powerMonitor.on('resume')`，Windows 休眠唤醒后自动重建 `fs.watch` 监听并通知前端刷新/静默补同步。
  - 优化 `board.js` 中 `renderPositions()` 的节点查找与主题分区聚合（单次 `Map` 分组，消除大规模画布重复线性扫描）。
- **0.9.8 记忆质量、降噪去重与决策演变**：
  - `local-filter.js` 新增常见 Agent 包装噪音过滤（保留 `project.chats` 原文）；`incremental-sync.js` 扩充短口水指令过滤、清理标题 Markdown 噪音、细化 `约束/决策/问题/待办/想法` 分类，并升级规范化 + 高相似去重（绝不吞掉与锁定卡的冲突）。
  - `review-cards.js` 增强离线 `localReview`：检出规范化重复、同名异文冲突与未确认重复草稿关联。
  - `project-overview.js` 新增只读 `decisionTimeline(project)`，在「项目历程」弹窗展示锁定红线、已确认共识与替代/冲突/试改演变链。
  - 核对收件箱新增关键词筛选与本页批量确认/驳回（单次撤销，自动摘录保持零打扰）；健康面板支持一键合并完全重复副本并保留全部出处。
- **0.9.9 新手上手与体验打磨**：
  - 空白项目首页自动展示 3 步开始卡；「历史记录与设置 → 新手指引（3 分钟上手）」提供零术语 4 步交互指引；MCP 仓库按 `dirExists` 自动提示本机 Agent 目录检测结果。
  - 新增画布快捷键（`Ctrl/Cmd+F` 搜索、`Ctrl/Cmd+Y` 重做、`0` 居中、`+`/`=` 放大、`-` 缩小）；全量补齐长文本换行与语义颜色令牌，打包隐私检查新增 `semantic-cache` 拦截。
- **验证与发行**：
  - `npm.cmd run typecheck` 通过；`scripts/verify-release.ps1 -AntigravityProject opc -OllamaPort 11434 -Package` **38/38 项全部通过（0 跳过）**（新增 `verify-stability-097.mjs`、`verify-quality-098.mjs`、`verify-ux-099.mjs` 及桌面端新增自测）。
  - 发行包：`releases/ThreadMind-win-x64-20261221-111805.zip`（161,239,528 字节），内置 `mcp-server.mjs` 与 `%APPDATA%\ThreadMind\mcp-server.mjs` 哈希核对一致（旧脚本已备份为 `mcp-server.mjs.pre-1.0.0-rc1.bak`）。
  - 未强制关闭运行中的旧版桌面程序；真实七天同步观察、异机恢复演练、陌生用户 10 分钟接手实测与 `对照记录.csv` 的 12 条双场景 A/B 实验仍待用户开展。

## 2026-12-21 · Windows 1.0.0-rc.2

旧项目及其历史帧首次加载时补齐 ID，迁移可确认归属的语义开关和用量记录。按项目独立调度后台同步和唤醒检查，保留前台视图。项目列表展示最近自动检查时间和当日匹配次数。旧项目缺省主题按原画布保留。

额外运行模拟发现 RC1 的近似去重误合并编号不同的记录，初次仅得 100 张卡。调整后 210 条记录与 1 张来源卡全部保留，七次中断后均恢复。该模拟已加入发布脚本。内部中间包 165906 已隔离，请使用最终包 170149。

最终包 ThreadMind-win-x64-20261221-170149.zip，SHA256 为 97e9ac82e0832ac5e8339764be6d6b4601564e8006bac2e3abfabf737b49c34d。40 项发布检查全部通过，零跳过，打包后的桌面自测通过。独立通过 600 次写入压力测试、三项目七天调度模拟、ZIP 全部 107 项 CRC 和重建资源比对。真实工作区读取后仅在内存验证 ID 分配。保留正在运行的 RC1 和已安装 MCP，尚未在实际工作区执行升级。详见 [RC2 发布前复核](docs/RC2发布前复核.md)。

## 2026-12-21 · Windows 1.0.0-rc.3

已绑定会话按最近更新与历史轮询分批读取。普通操作按所属项目撤销重做，结构变更保留工作区顺序。修正 AI 提议与问题误分类、中文输入中断、切换页面滚动残留、关闭草稿后同步暂停及画布首帧越界。详见 [RC3 功能与界面复核](docs/RC3功能与界面复核.md)。

41 项发布脚本通过，零跳过。隔离桌面和发行版复测各覆盖 21 个界面与 3 组尺寸主题。600 次并发写入、10,080 轮模拟、67 段会话目录、5,000 项分页模拟通过。最终包 ThreadMind-win-x64-20261221-172513.zip，ZIP 完整性通过，SHA256 为 12a741197e450dd55d89d1c1e4ad9cd1c3a5a6d813fabc9177d29123c45f5ff4。RC1 111805 保留运行，未替换已安装 MCP，未在真实工作区执行升级。源码尚未提交。

## 2026-12-24 · 移除可视化询问 + 自动生效钩子

- **移除可视化询问**：删除 3D 粒子球界面内的「向思绪提问」问答面板（`project-ask.js`、`question-evidence.js` 及 `#ask-*` DOM/CSS/测试断言）；「思绪对话」改名为「3D 粒子球」，保留旋转粒子球与想法气泡作为纯视觉展示，不再触发模型调用。后端 `/api/ai/ask` 暂留未接 UI。
- **自动生效（生命周期钩子）**：新增 `server/threadmind-hook.mjs`：
  - `session-start`：按 cwd/workspacePaths 匹配项目，输出 Antigravity `injectSteps.systemMessage`、Codex / WorkBuddy `hookSpecificOutput.additionalContext`，自动注入最新停点、红线计数与接手规则；
  - `stop`（Antigravity / WorkBuddy）：会话超过 60 秒且本轮没有新停点时，提醒一次调用 `threadmind_save_checkpoint`（只提醒一次、防循环；Codex Stop 仅放行）；已有新停点则静默；
  - `initialize` 返回 `instructions` 自动接手包，覆盖没有钩子的 MCP 客户端；
  - `mcp-installer` 一键接入同时写入 `~/.gemini/config/hooks.json`、`$CODEX_HOME/hooks.json`、`~/.codebuddy/settings.json`（保留原配置并备份 `.threadmind.bak`），卸载同步清理；`resolveNodePath` 优先稳定系统 Node，避免落到其他应用版本化运行时。本机三端钩子已启用。
- **验证**：typecheck 通过；`verify:desktop` 全绿（UI audit 16 surfaces、粒子球纯视觉、无询问 UI 等）；`verify-hooks`（新增）、`verify-mcp`、`verify-mcp-installer`、`verify-mcp-budget`、`verify-custom-agents` 通过；用真实库副本冒烟验证「盐城比赛」自动接手包输出正确。未重打发行包。

## 2026-12-24 · 移除「历史记录与设置」抽屉（全面做减法）

- 删除整个「历史记录与设置」抽屉与侧栏入口：撤销/重做面板、核对与资料入口、项目版本与恢复、当前项目管理（记忆健康与用量、管理主题、导入文字对话、新建想法卡片、仅本地保护、绑定文件与增量同步、导入/导出项目、导出 Markdown 摘要）、显示（外观/字号）、项目对话列表、最近改动、工作区备份与恢复、新手指引、恢复默认示例。
- 同步下线底层：`memory-health.js/.css`、`menu()`、健康/版本/文件绑定/导入导出/主题字号切换/引导/示例等动作分支与主进程 IPC（`tm:folder`、`tm:pick`、`tm:file`、`tm:memoryReport`、`tm:clearSemanticCache`、`tm:workspaceBackup`、`files.cjs`）；`acceptChat` 仅保留已存对话整理路径。
- 保留其他入口已有能力：侧栏撤销/重做按钮与快捷键、协作总览「核对与资料」、项目切换/删除、MCP 仓库、自动增量同步、协作总览、3D 粒子球、卡片详情、Agent 详情、已存对话整理。
- 自测同步精简并全部通过：`npm run typecheck`、`npm run build:web`、`npm run verify:desktop`（UI audit 12 面、Project creation、AI config/vault、Antigravity import、Inbox quickState、实时 MCP 同步、同步目录、项目删除、自定义 Agent、3D 粒子球、Stages、跨项目撤销、离线恢复）；独立 `verify-*.mjs` 除需外部入参的 `verify-antigravity`/`verify-holdout`/`verify-local-model` 外全部通过。
- 未重新打包 Windows 发行包。


## 2026-12-24 · 删除应用内 AI 接入；主题切换独立保留；MCP 工具精简为 5 个

- 移除应用内 AI 接入：删除 `server/ai-middleware.mjs`、`server/deep.mjs`、`server/organize.mjs`、`desktop/credentials.cjs` 与 Vite AI 代理插件；移除主进程 `tm:ai` / `tm:credential` / `tm:recall`、预加载 `ai` / `credential` / `recall` 与侧栏「AI 接入」入口；前端删除 AI 配置弹窗、密钥/供应商切换、API 整理、AI 全局/分支续写、AI 深度整理与影响推演等调用路径；删除 AI 专属样式与 5 个 AI 专项验证脚本（verify-holdout / local-model / organize / recall-reliability / web）。
- 保留本地能力：离线预览整理、本地查重深度整理、本地规则影响推演、本地续写分支、本地确定性分析；`validateProposals` 迁入 `src/canvas/review-cards.js`。
- 主题切换独立保留：左侧栏底部改为「深色主题/浅色主题」切换按钮（`data-a=toggleTheme`，浅/深色图标与文案），沿用工作区 `data.theme`、`tm:theme` 原生同步与持久化。
- MCP 工具精简为 5 个核心：`threadmind_list_projects`、`threadmind_get_handoff`、`threadmind_get_context`、`threadmind_search_evidence`、`threadmind_save_checkpoint`；删除 `threadmind_get_related`、`threadmind_get_constraints`、`threadmind_propose_memory` 及对应提示/规则/界面清单；更新 mcp-installer 项目规则文案与 MCP 页面工具列表。
- 打包脚本同步：`package-windows.ps1` 不再复制 AI 模块，补上 `threadmind-hook.mjs`；`verify-release.ps1` 移除已删除的 web/holdout/local-model 分支；随包 `README.zh.txt` 删除 AI 整理章节并改为 5 个核心 MCP 工具与主题切换说明。
- 验证：`typecheck`、`build:web`、`verify:desktop` 全绿（UI audit 11 surfaces、主题切换持久化、3D 粒子球纯视觉）；全部独立 `verify-*.mjs` 通过（仅 `verify-antigravity` 需外部项目入参）。

## 2026-12-24 · 版本定名 1.0.0-final；文档、参赛材料与截图对齐做减法后的现状

- 版本号从 `1.0.0-rc.3` 更新为 `1.0.0-final`：`app/frontend/package.json`、`package-lock.json`、`package-windows.ps1` 内嵌 package.json、随包 `desktop/README.zh.txt`。
- `AGENTS.md`：记录绑定项目 ID，并把规则模板对齐到 mcp-installer 当前生成的 5 工具版本（去掉 `get_related`、`propose_memory` 引用）；同步工作区根目录 `opc盐城/AGENTS.md`。
- 文档重写：`README.md`（5 个 MCP 工具、生命周期钩子自动接手、纯本地整理、3D 粒子球纯视觉、可用验证命令）、`docs/多Agent共享仓库与MCP接入.md`、`docs/Windows本地版.md`、`docs/多来源与版本验收.md`、`desktop/README.zh.txt`。
- 参赛材料：`submission/01` 与 `submission/02` 去掉已删除的 AI/问思绪/2D 画布/健康面板/8 工具描述，改为 5 工具、钩子、1.0.0-final 与历史模型调用记录；截图改为当前界面（协作总览、3D 粒子球、核对与资料、项目进展），删除 10 张改版前截图。
- 验证：`typecheck`、`verify-mcp`、`verify-mcp-installer`、`verify-hooks`、`verify-codex` 通过；`verify:desktop` 通过并同时产出新界面截图。

## 2026-12-24 · v1.1 事务边界修复（杜绝 Hook 过期扫描与迁移时的并发覆盖）

- **问题现象**：Code Review 核查发现 `threadmind-hook.mjs` 的 `runSessionStart` 在事务外读出旧 `workspace` 快照并算完文件 SHA256 后，再开启 `BEGIN IMMEDIATE` 直接整份写回旧快照；若期间有其他 Agent 执行 `save_checkpoint` 或桌面端保存，会出现后写覆盖先写、丢失新写入数据。`migrateV11IfNeeded`（`mcp-server.mjs` 与 `desktop/store.cjs`）同样在事务外读取 `user_version` 和 `workspace`。
- **根因**：读-改-写链路没有全部收口在同一个 `BEGIN IMMEDIATE` 写事务内（磁盘哈希计算与数据库写入混在同一个调用路径里）。
- **解决方法**：
  1. `scanProjectAnchors`（`server/mcp-server.mjs`）拆为两阶段：先在事务外只读 `memory_anchors` 并计算文件 SHA256；发现变动后，再于 `BEGIN IMMEDIATE` 内调用 `readWorkspace(db)` 重读最新快照、打标 `stale`/`待复核` 并同步 `memory_cards` 与 `workspace`（支持调用方已开启事务时直接复用 `db.isTransaction`）。
  2. `threadmind-hook.mjs` 改为直接调用 `scanProjectAnchors(db, project, { persist: true })`，并接收返回的最新 `{ state, project }`。
  3. `migrateV11IfNeeded`（`server/mcp-server.mjs` 与 `desktop/store.cjs`）在 `BEGIN IMMEDIATE` 内双重检查 `PRAGMA user_version` 并重读 `workspace` 后再执行迁移与 `syncRelationalState`。
  4. `scripts/verify-governance.mjs` 新增两项回归用例：模拟过期快照并发覆盖测试（确认 `demo2.js` 标为过期且并发写入记录不丢失），以及 `threadmind_save_checkpoint` 内联 `mergeBranch` 测试。
- **心得**：涉及「先做慢 IO（磁盘/网络/哈希）、再写 SQLite」的场景，一定要把慢 IO 放在事务外，把**重读最新状态 + 校验 + 写入**严格包进同一个 `BEGIN IMMEDIATE` 事务里，既不阻塞其他写者，也不拿旧快照覆盖新数据。

## 2026-12-24 · v1.1.0 开源门面补齐、顶部栏与 2D 可视化遗留清理、重新打包

- **开源与发布门面**：新增根目录 MIT `LICENSE`；新增 `.github/workflows/ci.yml`（push/PR 到 `main` 时使用 Node 22 自动执行 `typecheck`、`build:web`、`verify-governance`、`verify-storage-recovery`、`verify-hooks`、`verify-mcp`）；在 `README.md` 顶部显眼标注「启用 MCP 需本机 Node.js 22.5+」；版本号统一升至 `1.1.0`（`package.json`、`package-windows.ps1`、`desktop/README.zh.txt`）。
- **移除顶部搜索/`同步并整理`栏与 2D 可视化遗留**：
  - `shell.html` 删除 `<header class="bar paper">`（含 `#tm-q` 搜索框、`#tm-results` 与 `同步并整理` 按钮）。
  - `canvas.css` 移除 2D 白板网格点阵背景（`--dot` / `--grid`）及 `.bar` / `.bar.compact` 样式。
  - `board.js` 清理 1,621 行（4,824 → 3,203 行）不可达的 2D 画布渲染、拖拽、缩放、分支发现、顶部搜索和 `makeStubEl` 占位代码，并同步移除 `tree-layout.js` / `canvas-branches.js` 引用。
- **踩坑与修复**：
  - **问题现象**：`npm run verify:desktop` 首次运行时，`Realtime external MCP write -> watcher push -> chat orb auto-refresh` 超时，提示 `#chat-orb-sub` 仍停在旧条数。
  - **根因**：删除 2D 画布拖拽块时一并删掉了 `let drag = null`，但 `checkExternalSync()` 里仍留有 `if (dialog || draft || drag || ...)`，抛出 `ReferenceError` 后被外层 `catch {}` 静默吞掉，导致外部同步不再触发。
  - **解决方法**：全量搜索清理 `board.js` 中 3 处残留 `drag` 引用，重跑 `npm run verify:desktop` 全部通过。
  - **心得**：大规模删死代码后，必须警惕被 `try { ... } catch {}` 静默吞掉的 `ReferenceError`，端到端真实 UI 回归测试非常值钱。
- **验证**：`typecheck`、`build:web`、`verify-governance`、`verify-storage-recovery`、`verify-hooks`、`verify-mcp`、`verify:desktop` 全部通过。

## 2026-12-24 · 清理历史包袱（移除 `app/backend/` 与 `?legacy` React 前端）+ `writeWorkspace` 事务护栏

- **清理 `app/backend/` 与 `?legacy` 旧 React 页面**：
  - `git rm -r` 删除早期 Python FastAPI 原型 `app/backend/` 及 `app/frontend/src/` 下全部旧 React 文件（`App.tsx`、`main.tsx`、`api.ts`、`markdownDiff.ts`、`styles.css`、`types.ts`、`utils.ts`、`components/`、`pages/`）。
  - 精简 `src/start.js` 为单行入口 `import './canvas/board.js'`，更新 `index.html` 标题、`README.md` 目录树、`tsconfig.app.json`（`allowJs: true`）与 `vite.config.ts`（移除 React 插件）。
  - 卸载 6 个不再使用的 React 相关依赖（共移除 **53 个 npm 包**），`package.json` 与 `package-lock.json` 保持同步。
  - **构建瘦身**：`build:web` 从 `1,615 modules / 1.41s / ~680 KB` 降至 **`26 modules / 309ms / 252 KB`**（减少 **63%**，构建提速 4.5 倍）。
- **`writeWorkspace` 防御性事务护栏**：在 `server/mcp-server.mjs` 的 `writeWorkspace()` 开头增加 `if (!db.isTransaction) throw Error(...)`，从代码层面锁死未来任何调用方绕过 `BEGIN IMMEDIATE` 写锁的可能，并同步更新至 `%APPDATA%\ThreadMind\mcp-server.mjs`。
- **验证**：`typecheck`、`build:web`、`verify-governance`、`verify-storage-recovery`、`verify-hooks`、`verify-mcp`、`verify:desktop` 全部通过。
