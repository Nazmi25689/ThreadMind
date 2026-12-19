<!-- >>> ThreadMind Project Rule Start >>> -->
## ThreadMind（思绪）项目级跨对话记忆规则

本项目已绑定到思绪共享仓库中的 `盐城比赛`。以下规则**仅对当前项目目录及其子目录生效**，不会影响其他项目：

- **新对话开始时**：先调用 `threadmind_get_handoff`（project: "盐城比赛"）读取最新进度、已确认共识、锁定红线与已否决方案，再开始动手。
- **核查历史原因或原话时**：按需调用 `threadmind_search_evidence` 检索原话依据，避免凭印象猜。
- **阶段完成或交接前**：调用 `threadmind_save_checkpoint` 记录当前停点、改动文件、验证结果与踩坑心得；如产生新的共识/约束候选，调用 `threadmind_propose_memory` 提交待核对记忆（切勿覆盖已锁定条目）。
<!-- <<< ThreadMind Project Rule End <<< -->
