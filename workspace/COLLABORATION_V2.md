# 工作台 V2 协作协议与执行记录

适用于 `workspace/frontend` 和 `workspace/backend`。V2 指产品迭代，分工数据的首个版本是 `metadata.assignments.version = 1`。沿用现有消息通道、Agent 连接与 Git 快照。

## 一条消息，两份指令

在会话输入以下内容，选择 **Split by agent** 查看分工，再发送。也可以先点 **Assign**。

```text
检查注册流程
@alpha 检查输入校验并修复空值问题
@beta 检查帮助文档里的注册说明
```

第一行是共同背景。行首的 `@名字` 开始一段分工，段内可以换行。代码围栏和行内提及不新建分工。未选择拆分时，普通消息沿用现有路由，多个有效提及只向第一位派发。**Hand off** 把答复正文和目标 Agent 放到可编辑草稿中，仍需用户发送。

```json
{
  "type": "workspace.message.posted",
  "source": "human:user",
  "target": "channel/general",
  "payload": {
    "message_type": "chat",
    "content": "检查注册流程\n@alpha 检查输入校验并修复空值问题\n@beta 检查帮助文档里的注册说明"
  },
  "metadata": {
    "assignments": {
      "version": 1,
      "context": "检查注册流程",
      "items": [
        { "agent": "alpha", "instruction": "检查输入校验并修复空值问题" },
        { "agent": "beta", "instruction": "检查帮助文档里的注册说明" }
      ]
    }
  }
}
```

- 由客户端发送人类会话消息。服务端验证至少两位不同的在线工作区成员、非空指令以及版本号。分工请求不应自行指定 `target_agents` 或叠加 `parallel_batch`、审批答复。
- 原始事件 ID 是本次分工的 `task_id`。会话历史保留完整分工。使用 `GET /v1/events?network=…&target_agents=alpha` 定向轮询的连接器只收到共同背景与自己的指令。附件共用。完整历史和广播仍可见全部分工，不能用作成员间保密机制。
- 调度期间的 `dispatch_pending` 用于避免在完成目录检查前读取任务。当前等待机制在单个 Go 服务进程内生效。
- 同一工作目录按顺序执行。已派发的目标位于 `target_agents`，等待的目标位于 `queued_agents`。队首启动时服务端重新取基线，用 `queued_wake` 单独投递对应指令。不同目录可以并发。未绑定目录时无法判断文件是否重叠，也没有 Git 归因。此路径不会自动创建独立 worktree。

## 事件与展示

| 信息 | 来源与行为 |
| --- | --- |
| Agent 运行状态 | 连接器上报的 `workspace.agent.turn.updated` 与 `agent-turns`，结合待审批和排队状态展示。在线不代表正在执行。 |
| 进度 | `thinking`、`status`、`todos`、工具调用和回复预览不会提前释放目录。仅展示连接器返回的摘要和步骤。 |
| 工具 | 优先识别 `metadata.tool_name` 等标识。用发送者、执行轮次或任务、调用 ID 合并起止事件。 |
| 介入 | `tool_approval_request`、`questions` 和 `decision_questions` 在对话中处理。对应卡片可见时隐藏重复的答复行。 |
| 结束 | 有目录快照的执行按 `turn_id` 区分。Agent 的普通最终 `chat`、`response` 或 `error` 结算，工具审批请求和答复除外。连接器应使用进度事件表达中间结果。 |
| 文件 | `metadata.turn_changes` 关联文件清单。选择文件用会话、轮次和路径获取 Diff，切换同名文件时丢弃上一请求的结果。 |

## 审阅与回滚

新轮次在交给队首之前保存结束快照。已跟踪文件比较开始和结束两个 Git 版本。检查点沿用现有清理周期。未跟踪文件只保留指纹，后续变化时拒绝用新内容冒充原结果。旧记录缺少结束快照时，界面明确标记基线到当前检出目录的差异。对有结束快照的轮次，回滚前校验 HEAD 和涉及文件的状态，发现后续改动即停止。检查与写入之间仍有外部程序改动文件的可能。

## 复测

1. 在 `workspace/backend` 运行 `go test ./internal/handlers -count=1`。重点用例为 `TestExplicitAssignmentRouting`、`TestAssignmentQueueRetainsScopeUntilFinalReply`、`TestFinishedTurnDiffDoesNotIncludeLaterEdits`。
2. 在 `workspace/frontend` 运行 `npm run typecheck -- --incremental false`。Web 回归覆盖 `composer-and-channel`、`agent-navigation`、`core-loop`、`session-workbench`。
3. 用两个测试连接器绑定同一临时仓库。第一轮替换一行，第二轮追加一行。在 **Execution** 分别打开同名文件，首轮不能出现后加的内容，第二轮应只有一行新增。切换工作区后确认同名会话的草稿互不覆盖。
