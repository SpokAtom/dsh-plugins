# 会话间咨询（dsh-session-consult-sync）

让一个会话向另一个会话提问，或把有交付和验收要求的任务交给对方。接收方通过带来源标记的消息收到请求。咨询返回回执，结构化答案随后送达。交接由接收方表态和交付，发起方负责验收。

## 安装

```sh
dsh plugin --profile <名字> add dsh-session-consult-sync
```

如果已安装旧包 `@spokatom/dsh-session-consult`，请先卸载旧包。安装后在「插件」页启用。

## 工具加载

默认按需加载。在普通会话中，模型只看到 `load_session_tools`。用户可以直接说“问一下设计会话，图标用什么尺寸”或“交给测试会话复核清单，完成后由我方验收”。模型选择加载模式，加载本身不会发消息、读取便条或启动任务。

| 模式 | 当前回合可用的工具 |
|---|---|
| `consult` | `consult_ask` 发起咨询、`consult_open` 建立持续通道。被咨询过的会话还可用 `consult_note` 留言 |
| `handoff` | `handoff_start` 发起需要验收的任务交接 |
| `status` | `consult_status` 查看咨询、通道并领取便条，`handoff_status` 查看交接记录 |

当前回合可以加载多个模式。回合结束后，临时工具收起。未完成的工作根据台账自动提供相应工具，重启后仍按角色恢复。

- 咨询接收方可用 `consult_answer` 回答。发起方可用 `consult_wait` 短暂等待，或用 `consult_cancel` 放弃未完成的咨询。已打开的通道可用 `consult_close` 关闭。
- 交接接收方可用 `handoff_reply` 接受、澄清、拒绝、报告进度或交付。发起方用 `handoff_verify` 验收、要求修改或取消。交付后接收方等待验收，收到修改要求后可再次交付。

## 配置

在对应配置目录的 `cordis.patch.yml` 中覆盖 `session-consult` 配置项。保留已有的访问范围和其他自定义字段。

```yaml
- id: session-consult
  config:
    access: workspace
    toolLoading: on-demand
```

| toolLoading | 行为 |
|---|---|
| `on-demand` | 默认。空闲时仅有加载入口 |
| `eager` | 全量提供原有 12 个工具。旧宿主没有 `tools.include()` 时使用此项 |
| `passive` | 仅被动接收。空闲时没有插件工具，处理收到的咨询、交接及已有未结事项，不提供新咨询或交接入口 |

`access` 默认是 `workspace`，只允许向同一工作目录的会话发起请求。`allowlist` 使用同名数组指定允许的目标会话 ID。`all` 允许任意本机会话。加载策略不会扩大授权范围。

## 行为

- 咨询没有硬截止时间。`soft_deadline_minutes` 只提醒仍在等待。`consult_wait` 单次最多等待 60 秒，超时后咨询仍然有效。
- 会话 ID 和标题使用不同字段。咨询使用 `session_id` 或 `session_title`，交接使用 `target_session_id` 或 `target_session_title`。
- 在采用程序调用工具的模式中，加载后需在下一次程序调用中使用新工具。

## 验证

在源码目录中运行 `npm run check`，校验工具参数、会话隔离和恢复行为。

## 许可证

Apache-2.0。
