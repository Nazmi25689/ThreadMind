<!-- >>> ThreadMind Project Rule Start >>> -->
## ThreadMind（思绪）项目级跨对话记忆规则

本项目已绑定到思绪共享仓库中的 `盐城比赛`（项目 ID：`9ef04f2a-8437-4c65-8b2b-409bbab8ea3d`）。以下规则**仅对当前项目目录及其子目录生效**，不会影响其他项目：

- **新对话开始时**：先调用 `threadmind_get_handoff`（project: "盐城比赛"（或 ID "9ef04f2a-8437-4c65-8b2b-409bbab8ea3d"））读取最新进度、已确认共识、锁定红线与已否决方案，再开始动手。
- **收到具体任务时**：如有 `threadmind_get_context`，传入 project: "盐城比赛"（或 ID "9ef04f2a-8437-4c65-8b2b-409bbab8ea3d"） 和 task。优先遵守有效约束，历史与待核对项不能当作已确认决定。
- **核查历史原因或原话时**：按需调用 `threadmind_search_evidence` 检索原话依据，避免凭印象猜。
- **阶段完成或交接前**：调用 `threadmind_save_checkpoint` 记录停点、改动、验证与踩坑。同一 Agent 保持 agent 标识不变，用 taskName 指定任务路径，子任务用 / 分隔，省略时更新主任务。复用当前上下文提取最多 8 条新增决定、要求、经验或待办，通过 memories 数组一并提交，缺少证据时不编造原话。
<!-- <<< ThreadMind Project Rule End <<< -->
