# 会话状态灯 · dsh-status-lamp

给 DeepSeek Harness 侧栏会话行补一盏**会话状态灯（状态指示灯）**：画出 DSH 画不出的两种状态——**空闲**与**归档**，再加上属于空闲细分的**挂起**。待审批、进行中、有新结果的灯一律不动。

[English](README.md) | 简体中文

![三种灯](docs/legend-zh.svg)

## 它补了什么

DSH 对空闲会话的行首什么都不画，归档行的行首也是空白——三种不同的情况看起来一模一样。插件用三个点区分：

- **🔵 空闲**——没在干活的会话
- **⚪ 已挂起**——有意识地收起来：手动标记，或 5 天没对话后自动挂起
- **⚫ 已归档**——画在相对时间左侧，因为 DSH 对归档行的行首是硬编码留空

挂起的会话按定义就是没在运行的；一旦重新运行（新对话或开始任务），**挂起标记自动解除**，行首交给原生进行中环，跑完再回到空闲蓝点。

## 三种灯

| 灯 | 状态 | 何时出现 | 画在哪 |
|---|---|---|---|
| 🔵 | 空闲 | 原生主状态为 idle 且未被挂起 | 行首 |
| ⚪ | 已挂起 | 手动标记，或最后活动 ≥ 5 天；会话一开始运行就解除 | 行首 |
| ⚫ | 已归档 | 会话在 DSH 的归档集合里 | 相对时间左侧 |

原生**待审批 / 进行中 / 未读**继续用 DSH 自己的灯；挂起不会盖住运行中的行，运行也会清掉挂起标记。

## 状态机

下面的图 GitHub 会直接渲染；npm 页面不渲染 Mermaid，会显示成代码块，可看静态图 `docs/state-machine.png`（亮色）或 `docs/state-machine-dark.png`（暗色）。

```mermaid
stateDiagram-v2
    direction TB

    classDef idle fill:#e8f0fe,stroke:#2f6feb,stroke-width:1.5px,color:#1f2328
    classDef hold fill:#fdf4e3,stroke:#d99a2b,stroke-width:1.5px,color:#1f2328
    classDef archive fill:#eef0f3,stroke:#8b8f98,stroke-width:1.5px,color:#1f2328
    classDef native fill:#f5f7fb,stroke:#8fa3c8,stroke-width:1.5px,color:#1f2328

    state "空闲（蓝点）" as Idle
    state "原生状态（运行 / 待审批 / 未读）" as Native
    state "已挂起（灰空心）" as OnHold
    state "已归档（灰实心）" as Archived

    class Idle idle
    class OnHold hold
    class Archived archive
    class Native native

    Idle --> Native: ①运行/审批/未读
    OnHold --> Native: ①同上（清标记）
    Native --> Idle: ②跑完/已读/审批完成
    Idle --> OnHold: ③挂起（手动或 ≥5 天）
    OnHold --> Idle: ④取消挂起
    Idle --> Archived: ⑤归档
    OnHold --> Archived: ⑥归档（保留标记）
    Archived --> Idle: ⑦解除归档：无标记且 <5 天
    Archived --> OnHold: ⑧解除归档：有标记或 ≥5 天
    Archived --> Native: ⑨解除归档：运行中/未读
```

颜色：蓝 = 空闲、琥珀 = 已挂起、灰 = 已归档、淡蓝灰 = 原生状态（插件不接管）。

## 判定顺序

```text
1. 原生待审批 / 计划待审 / 待问答  -> 原生琥珀点（插件不介入）
2. 原生活跃（运行中 / 子代理运行中）-> 原生动画环（插件不介入）
3. 原生未读完成                    -> 原生绿点（插件不介入）
4. 手动挂起标记                    -> ⚪ 已挂起
5. 最后活动 ≥ 5 天且未被唤醒        -> ⚪ 已挂起
6. 其余                            -> 🔵 空闲
```

- 「最后活动」取 DSH 会话列表快照里的 `updatedAt`，不读会话正文。
- 挂起是视觉状态：它不会停止任务，也不会阻止任务启动。

## 安装

前置：DSH 0.2.2-rc.1 或更新版本；知道你实际运行的 profile（桌面版是 `desktop`，Web 版是 `web`）。

**方式一 —— npm（推荐）**

```sh
dsh plugin --profile desktop add dsh-status-lamp
```

**方式二 —— GitHub（生产环境锁 commit）**

```sh
dsh plugin --profile desktop add "github:SpokAtom/dsh-plugins#main&path:public/dsh-status-lamp"
# 锁定版本：dsh plugin --profile desktop add "github:SpokAtom/dsh-plugins#<commit>&path:public/dsh-status-lamp"
```

**方式三 —— 本地目录（开发用）**

```sh
dsh plugin --profile desktop add "<local-path>"
```

装完重启应用（`desktop` profile 只在启动时读 bundles）；Web 端刷新页面即可。

**验证**：「插件」页出现「会话状态灯」，侧栏空闲会话行首出现蓝点。

## 使用

DSH 自己的会话「…」菜单已经提供「标记为已读 / 标记为未读」，并由原生绿色未读点反映。本插件不再重复添加这一动作，也不改动原生未读灯。

### 1. 手动挂起 / 取消挂起

「挂起/取消挂起」在会话菜单的 footer 中紧挨位于原生「归档」上方、分隔符下方，并使用与原生归档相同的 outline 图标风格。

1. 鼠标悬停会话行，点行尾的**暂停**按钮；或右键会话行、点「…」按钮后选「挂起会话」。
2. 行首变成灰空心环。
3. 再点同一个悬停按钮（此时是**播放**图标），或在菜单里选「取消挂起」，恢复蓝点。

悬停栏的归档位置由插件的动态按钮占据：普通行显示「挂起」，已挂起行显示「取消挂起」，已归档行显示「取消归档」。原生置顶按钮保留；原生归档悬停按钮隐藏。会话菜单里的「归档」没有改。

取消挂起会记住唤醒时刻，5 天规则不会立刻把它重新挂起。

### 2. 5 天无对话自动挂起

最后活动距今满 5 天的会话会自动变成灰空心环，不需要刷新——后台有一个时钟定期重算。

阈值是一个常量，改完重新安装：

```js
// client.js
const AUTO_HOLD_MS = 5 * 24 * 60 * 60 * 1000; // 改成 7 天：7 * 24 * ...
```

### 3. 运行中的会话永远不会是挂起态

DSH 一旦报告会话在运行，挂起标记就被解除，所以灯不会和事实打架。运行中的会话菜单里也不提供挂起项。

### 4. 显示或隐藏会话和文件夹

1. 在**插件详情页**的「筛选模式」首选项中选择两个文案之一：**组合模式**（默认）或**多选模式**。这里不是在「视图选项」下拉里放开关。
2. 点侧栏「工作区」标题栏的**滑杆图标**打开「视图选项」；菜单只显示当前筛选模式对应的选项，原生筛选行被隐藏。
3. **多选模式**（在插件详情页选择）：三个复选框 **活跃**、**已挂起**、**已归档**，勾选哪一组就把哪一组加进来；全新安装默认只勾「活跃」。
   - **活跃** = 既没挂起、也没归档的所有会话（空闲、进行中、待审批、未读都算）；
   - 取消勾选「活跃」→ 连普通会话也一起隐藏；三个都勾 → 不隐藏任何会话。
4. **组合模式**（默认）：五选一预置，互斥：
   - **仅活跃**：只显示活跃会话；
   - **包含挂起**：显示活跃 + 已挂起，不显示已归档；
   - **所有**：显示活跃 + 已挂起 + 已归档；
   - **仅挂起**：只显示已挂起；
   - **仅归档**：只显示已归档。
5. **筛选工作区** 是单独一栏，位于最后一行按钮之前；下面的 **仅活跃文件夹** 始终独立于筛选模式，两种模式都可用。按完整 Workspace 成员判断，折叠文件夹也计算。文件夹自己的任意直属会话或任意子文件夹活跃就保留；只有它自己的所有直属会话和所有子文件夹都不活跃时才隐藏。
6. 筛选选项存在浏览器本地存储（升级后保留）；切换模式会分别记住多选模式和组合模式的最近选择，仅活跃文件夹保持独立。

> 如果之前把原生筛选留在了非默认状态（例如「仅显示已归档」），打开一次本菜单会自动重置为「全部对话」，保证复选框语义准确。

每个文件夹只统计**自己的直属会话**，最多显示 5 条符合筛选的会话；超过 5 条时该文件夹自己的底部出现「展开其余 N 个会话」，点开可看到全部匹配行；不足 5 条则没有展开行。子文件夹独立分页；父文件夹有直属会话超过 5 条时仍可显示自己的展开行。被筛选隐藏的会话不占这 5 个名额。

![筛选会话分组（示意图）](docs/filter-menu-zh.svg)

筛选模式是插件配置（`cordis.patch.yml` 的 `config.filterMode`），只在插件详情页切换；筛选选项和「仅活跃文件夹」存在浏览器本地，重启后保持。

### 5. 归档行

用 DSH 自带的归档功能（会话行菜单 → 归档），归档行会显示灰实心点。

## 数据与配置

| 数据 | 位置 | 形状 |
|---|---|---|
| 挂起标记 / 唤醒时刻 | 浏览器 `localStorage` → `dsh.status-lamp.hold.v1` | `{ "explicit": ["会话ID"], "awake": { "会话ID": 时间戳 } }` |
| 过滤开关 | 浏览器 `localStorage` → `dsh.status-lamp.show.v2` | JSON 字符串数组，如 `["active","hold"]`；旧 `show.v1` / `filter.v1` 会迁移 |
| 筛选模式 | 插件配置 `cordis.patch.yml` → `config.filterMode`（插件详情页的「筛选模式」首选项） | `combo`（组合，默认）或 `multi`（多选） |
| 组合预置 | 浏览器 `localStorage` → `dsh.status-lamp.filter-preset.v1` | `active` / `activeHold` / `all` / `hold` / `archived` |
| 多选记忆 | 浏览器 `localStorage` → `dsh.status-lamp.filter-multi.v1` | JSON 数组，如 `["active","archived"]` |
| 阈值 | `client.js` 的 `AUTO_HOLD_MS` | 修改后重新安装 |

清空所有手动标记：

```js
localStorage.removeItem('dsh.status-lamp.hold.v1')
```

## 兼容性

- 已在 **DSH 0.3.0-rc.3**、`desktop` profile、Windows 上验证。最低版本保持 `>=0.2.2-rc.1`：所需的 workspace 槽位和服务（`sidebar.workspaces.session.row.action`、`sidebar.session.row.leading/trailing`、`contextMenu.icon`、`workspaces` 的归档/取消归档）在 `@deepseek-ai/dsh-client-ui-workspace@0.2.2-rc.1` 包中存在；该运行时版本本轮没有重新实机测试。
- 使用官方扩展点：`slots`（`sidebar.session.row.leading` / `sidebar.session.row.trailing` / `sidebar.workspaces.session.row.action`）、会话行菜单（`ctx.contextMenus`）、`contextMenu.icon`、Client `locale` / `contextMenus` / `sessions` / `workspaces` 服务。
- 过滤项是 **DOM 级增补**：DSH 的「视图选项」菜单没有插件插槽，插件在菜单打开时克隆一个原生行插进「筛选会话」分组。**DSH 升级若改了菜单结构，这一项会静默消失，但不会破坏原生 UI。**

## 故障排查

| 症状 | 可能原因 | 处理 |
|---|---|---|
| 侧栏没有蓝点 | 插件没启用，或装到了别的 profile | 看「插件」页；确认装的是应用实际运行的 profile |
| 挂起会话显示蓝点 | 它正在运行或有未读结果 | 属预期：运行会解除挂起，原生灯优先 |
| 「视图选项」里没有这四个复选框 | DSH 版本改了菜单结构 | 升级插件；期间先用原生筛选行 |
| 勾选后列表没变化 | 当前视图没有归档/挂起会话 | 正常 |
| 重启后手动标记丢失 | 清理了站点数据或换了浏览器 | 标记是浏览器本地数据；自动挂起不受影响 |
| 工作区标题还在但下面空了 | 未勾选「仅活跃文件夹」；普通筛选只隐藏会话行，不隐藏分组 | 勾选「仅活跃文件夹」可隐藏完全没有活跃下属的文件夹 |

## 权限与隐私

- 不发起任何网络请求，不上传任何内容。
- 不写 Host、不写会话日志；归档与时间事实都读 DSH 自己的列表快照。
- 只在本机浏览器存储里保存挂起标记与过滤开关。

## 开发

```text
index.js               Host 半区（空实现，保持 bundle 成立）
client.js              全部逻辑：两个行席位、挂起菜单动作、过滤行
cordis.patch.yml       bundle patch：插入 status-lamp 行
locale/{zh,en}.json    插件管理器里的标题与描述
docs/                  中英双语示意图
```

改完 `client.js` 后需要重装（link 安装不会热更新）：

```text
plugin_manager: remove_bundle dsh-status-lamp -> install_bundle "<checkout-dir>"
```

## License

Apache-2.0
