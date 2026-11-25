# 对照 OpenCode 源码：任务会话的“干活能力”怎么补

> 2026-11-26。对照版本：`sst/opencode@c85b83e`（2026-11-25）。
> 目标不是把 NutBot 换成编码 Agent，而是看主流 Agent 怎么让一个子会话真正把事情做完，再挑适合我们的部分。

## 1. 结论先行

我们原来的双层架构方向是对的：主助理对话/分派/验收，任务会话执行。真正拖后腿的不是“有没有子会话”，而是**子会话手里的工具和上下文太弱**：

- 只能整文件 `write_file`，没有精确编辑，改一行也要重写整个文件；
- 没有 `grep` / `glob`，找代码只能靠 `list_dir` 一层层翻；
- 工具结果只给模型 6k 字符，历史只带 12 条，压缩阈值 6k token、摘要 500 字；
- 任务提示词没有“先读再改、改完必须跑测试、失败要修到过”的工程方法；
- 没有项目级 `AGENTS.md` 约定，也没有可复用的技能目录；
- 只读工具也串行执行，多个搜索/读取要排队。

这些不是“模型不够聪明”，是 Harness 没给它像主流 Agent 一样的执行条件。

## 2. OpenCode 的关键设计

| 能力 | OpenCode 的做法 | 源码位置 |
|---|---|---|
| 子会话 | `subagent` 工具立即返回 sessionID，子会话后台跑；结果以 `<background-result kind="subagent">` 合成消息回到父会话；可带 sessionID 继续同一个子会话 | `packages/core/src/tool/plugin/subagent.ts`、`session/execution/subagent-report.ts`、`session/subagent-completion.ts` |
| 子会话角色 | 内置 `general`（完整执行）和 `explore`（只读搜索，禁写/禁再开子会话）；角色有独立 prompt、权限、模型 | `packages/core/src/plugin/agent.ts` |
| 深度限制 | 子会话默认不能再开子会话，可用配置放开 | `session/subagent-depth.ts`、`tool/plugin/subagent.ts` |
| 精确编辑 | `edit` 用 `oldString/newString`，默认要求唯一匹配，支持 `replaceAll`；CRLF/LF、排版引号有容错；找不到时提示“可能已经改过”或给出最近行 | `packages/core/src/tool/plugin/edit.ts` |
| 分页读 | `read` 支持 offset/limit，按行号返回，最多 2000 行/50KB；目录也能读 | `packages/core/src/tool/plugin/read.ts`、`tool/read-filesystem.ts` |
| 搜索 | `grep` 走 ripgrep，`glob` 按文件名找；返回文件、行号、行预览 | `tool/plugin/grep.ts`、`tool/plugin/glob.ts` |
| 计划 | `todowrite` 维护当前会话的待办，模型每轮能看到；3 步以上主动用 | `tool/plugin/todo.ts`、`tool/todowrite.txt` |
| 并行 | 一次回复里的多个工具调用并发执行，结果按来源顺序落库 | `session/runner/step.ts` |
| 上下文压缩 | 结构化摘要：目标/要求/决定/已完成/进行中/阻塞/下一步/相关文件/重要上下文；保留最近原文；大输出写文件，模型只拿有界预览 | `session/compaction.ts`、`tool-output.ts` |
| 项目约定 | 自动发现 `AGENTS.md`，和全局/技能/MCP 指令分层注入；按 prompt cache 的前缀顺序排列 | `session/context.ts`、`instructions/` |
| 技能 | 技能有独立目录和 `SKILL.md`，系统提示只给目录，模型按需读完整步骤 | `skill/`、`tool/plugin/skill.ts` |
| 权限 | `allow / ask / deny` + 资源 pattern；按 agent、session 叠加；“always” 保存的是具体资源，不是整个工具 | `permission.ts`、`permission/policy.ts` |
| 工程提示词 | 明确要求：用工具真正改文件、先读代码再改、最小改动、改完跑测试、失败迭代、不要只输出方案 | `plugin/system-prompt/kimi.txt`、`gpt.txt` |

## 3. 我们这轮补了什么

### 3.1 工具层

- 新增 `edit_file`：精确替换，默认唯一匹配，`replaceAll` 支持多处；CRLF/LF 双向兼容；找不到时要求重新读文件，不猜。
- `read_file` 支持 `offset/limit`，返回 `next` 下一页位置。
- 新增 `grep` / `glob`：按内容/文件名找代码，跳过 `node_modules`、`.git`、`dist` 等目录。
- 新增 `todo_write`：任务计划写入会话状态，下一轮系统提示自动带上。
- 新增 `use_skill`：系统提示只列技能名和简介，需要时再读完整步骤。

### 3.2 执行循环

- 只读工具（读文件、搜索、看屏幕、读任务）在一步里并行执行；写操作保持串行。
- 单轮输出上限从 4096 提到 8192，避免写稍长文件时 JSON 被截断。
- 工具结果上限 6k → 24k 字符；历史窗口 12 → 30 条。
- 压缩默认阈值 6k → 16k token；有模型上下文信息时按 45% 动态放宽（上限 48k）。

### 3.3 上下文

- 新增 `AGENTS.md` 自动发现：从任务工作目录向上找，注入“项目约定”；任务工作区是项目目录时，项目规则直接生效。
- 技能目录注入系统提示。
- 待办清单注入系统提示。
- 压缩摘要改成结构化模板（目标/要求/决定/进展/阻塞/下一步/相关文件/重要上下文），保留路径、命令、错误信息。

### 3.4 任务提示词

任务会话现在明确要求：

1. 先用 `list_dir` / `glob` / `grep` / `read_file` 了解现状；
2. 3 步以上先 `todo_write`；
3. 改已有文件用 `edit_file`，不要整文件重写；
4. 每次改完跑测试/构建/类型检查，失败读错误继续修；
5. 只改相关代码，保持项目风格；
6. 不要跑两步就停；
7. `finish_task` 的 evidence 必须写具体命令/输出/路径。

主会话也明确：委派时写全目标、路径、约束、验收标准；已有项目把项目目录作为 workdir；验收看证据，不只看子会话说“完成了”。

### 3.5 权限

- 设备端不再因为“策略是 ask”而把普通 `run` / 浏览器操作打回；只有内置 deny 列表（破坏性命令）会硬拦。
- 支付/下单最后一步仍由助理层拦截，不代付。

## 4. 我们故意不照搬的地方

| OpenCode | 我们 | 原因 |
|---|---|---|
| 默认不主动开子会话，用户明确要求才委派 | 主助理默认把执行类工作交给任务会话 | 产品定位是私人助理，不是用户自己盯着的编码 CLI |
| 子会话结果只回一条合成消息 | 任务有状态机、事件收件箱、验收/打回、任务卡 | 用户要在手机/多设备上看到任务进度 |
| 权限以 ask 为主 | 只保留危险操作 deny | 用户明确不想一天到晚点授权 |
| 编码 Agent 的 Plan/Build 双模式 | 计划模式只限制工具，不强制走完整规划流程 | 保持对话轻量；需要时再出计划 |

## 5. 还没补的差距（按优先级）

1. **只读探索子会话**：OpenCode 的 `explore` 能便宜地调查代码库。我们现在所有任务都能写，调查任务也有写权限；可以加 `mode=research`，只给读/搜工具。
2. **文件/目录授权流程**：现在任务写操作只能在工作区内；如果用户让任务改一个工作区外的项目，只能把项目目录设为 workdir。还缺“任务中途申请目录授权”的机制。
3. **快照/回滚**：OpenCode 每步前抓文件快照，可看 diff、可恢复。我们没有，改错了只能靠 git。
4. **LSP/诊断**：OpenCode 有格式化，LSP 诊断还在演进。我们目前靠测试/构建反馈。
5. **网页检索/抓取**：OpenCode 有 `websearch` / `webfetch`；我们主要靠 Kimi 浏览器扩展，MCP 另接。
6. **权限资源粒度**：OpenCode 的 allow/ask/deny 能按命令/路径 pattern 配；我们目前是全局开关 + 内置 deny。
7. **CodeMode**：OpenCode 可把工具暴露成 JS API，一次脚本调多个工具，减少往返；我们仍是逐次 tool call。

## 6. 判断标准

一个任务会话算“能干活”，至少要满足：

- 能找到代码（glob/grep）；
- 能读懂代码（分页读、项目约定）；
- 能小步修改（edit_file，而不是整文件重写）；
- 能验证（run + 测试/构建）；
- 失败后能自己修（错误进上下文、循环继续）；
- 长任务不丢上下文（todo + 结构化压缩）；
- 主助理能验收（证据、验收项、打回）。

这轮先把这七条打通；下一步再做只读探索、目录授权和快照。
