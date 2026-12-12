# 会话咨询（dsh-session-consult-sync）

让一个 Agent 会话同步咨询另一个会话，并把对方的最终回复作为工具结果拿回来——全程不冒充用户。

问题以「转发消息」的形式投递给目标会话；调用方等待（事件驱动，没有超时判定），目标回合结束后把答案作为工具结果返回，并附带质量标记（`final` / `partial`）。目标可以用会话 id、标题或工作区来寻址，由访问模式控制。

## 工具

| 工具 | 作用 |
|---|---|
| `consult_ask` | 咨询另一个会话并等待结构化回答 |
| `consult_answer` | 提交对进行中咨询的回答 |
| `consult_open` / `consult_close` | 持久的多轮咨询通道 |
| `consult_note` | 给咨询过你的会话留便条 |
| `consult_status` | 查看最近的咨询、打开的通道与待取便条 |

## 安装

```sh
dsh plugin --profile <名字> add dsh-session-consult-sync
```

若当前 profile 已安装 `@spokatom/dsh-session-consult`，请先卸载旧包，再安装 `dsh-session-consult-sync`。更换包名需要重新安装。

然后在「插件」页启用。bundle 会注册 `session-consult` 行，默认 `access: workspace`。

## 配置

- `workspace`：只有同一工作区的会话可以互相咨询（默认）；
- `any`：本机任意会话。

## 行为

- 不设截止时间：目标还活着就一直等；`soft_deadline_minutes` 只提示「仍在等待」，不取消。
- 事件驱动结算：目标 `turn/end` 时返回；目标被销毁或移除时立即失败。
- 崩溃可恢复：咨询台账写在 profile 目录下，中断的咨询可恢复。

## 许可证

Apache-2.0。
