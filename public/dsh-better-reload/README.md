# dsh-better-reload

给 DeepSeek Harness（DSH）和 DeskMate 桌面端的「刷新」与「重启」。

- **侧栏 DSH 标志旁两个图标**：**刷新**（双环绕箭头）与 **重启**（环形箭头）。
- 设置里多一页 **设置 → 刷新与重启**。

没有「退出」按钮。

## 两个动作分别做什么

| 图标 | 做什么 | 什么时候用 |
|---|---|---|
| 刷新（双环绕箭头） | 调宿主 `hmr.runExclusive(() => reconcileProfile([]))` 重载文件有改动的插件，然后重建页面（`location.reload()`，可用设置关掉）。正在进行的回合、排队消息、草稿都在。 | 改了宿主插件代码 / `client.js` / 页面开久了变卡 |
| 重启（环形箭头） | 关掉并重新打开整个桌面应用（Electron 壳 + Host）。 | 改了 `package.json`、换了依赖、装了新 bundle、改了内置插件——这些热重载换不了 |

刷新遇到 `restartReason` / `pending` 一类换不掉的改动时会直接提示「这次改动要重新打开应用才生效」，
需要时用旁边的重启。

**防误触**：重启点第一下只弹出一个小红键，再点它才执行；点别处 / Esc / 移开鼠标 / 5 秒不动都会
收起。设置里可以关掉这个两步确认。刷新默认不弹确认（可以在设置里打开）。

**会丢什么**：重启会中断正在进行的回合；刷新不会中断生成，但重启/刷新时未发出的草稿可能丢。
所以重启前有确认。

## 快捷键

插件通过 DSH 自己的 `shortcuts` 服务注册了两条命令，会出现在 **设置 → 快捷键** 里，
可以改键位、也能和 DSH 其它命令一起做冲突校验：

| 平台 | 刷新 | 重启 DSH |
|---|---|---|
| 桌面 Windows / macOS | `F5` | `Ctrl+F5`（macOS `Cmd+F5`） |
| Web Windows / macOS | `Ctrl+Alt+F5`（macOS `Cmd+Option+F5`） | 再加 `Shift` |
| 桌面 / Web Linux | 不设默认 | 不设默认 |

桌面 Windows / macOS 的主用组合（F5、primary+F5）在 DSH 0.3 里没被占用：默认快捷键表里没有，
桌面主菜单的 accelerator 也只有 F12 与粘贴相关。Web 端不能用无修饰的 F5——DSH 的
`isWebBindingAllowed` 只放行带修饰的少数组合，所以 Web 默认改成允许的 `primary+alt+F5`。
Linux 两端没有可用的默认（桌面端不允许无修饰 F5，Web 端只接受三个固定组合），留空可在
「设置 → 快捷键」里自行绑定。

注册时机：本插件是 `immediately` 行，apply 时 `shortcuts` 服务可能还没注册，所以用
`ctx.inject(['shortcuts'], …)` 等服务就绪再注册；服务不存在时只是没有快捷键，其余照常。

## 适配

| 端 | 版本 | 状态 |
|---|---|---|
| 官方 DSH 桌面端 | 0.3.0-rc.3（Windows） | 验证 |
| DeskMate 桌面端 | 桌面端自带 DSH 0.2.2-rc.5 核心 | 验证（`DeskMateRuntime.exe`） |
| `dsh web`（浏览器） | — | 只能刷新；重启接口会拒绝 |

- 判定「是不是桌面端」用的是「父进程镜像名 == 自己 `process.execPath` 的镜像名」，
  **不写死 exe 名字**，所以 `DeepSeek Harness.exe`、`DeskMateRuntime.exe` 都认。
- 重启目前只在 Windows 实现（用 PowerShell 助手 + WScript 启动器；见 [docs/DETAIL.md](docs/DETAIL.md)）。
- `engines.dsh` 写 `0.2.2-rc.5 || >=0.3.0-rc.2 <0.4.0-0`。

## 截图

在 DSH 0.3.0-rc.3（Windows）实机截取。把鼠标停在侧栏 DSH 标志旁的两个按钮上，悬停提示的
最后一行是当前生效的快捷键（取自 DSH 的快捷键设置；在「设置 → 快捷键」改过键位后，提示会跟着变）：

**刷新**（悬停提示：热重载插件并重建页面 · 快捷键 F5）

![侧栏刷新按钮及提示（含快捷键 F5）](docs/screenshots/sidebar-refresh.png)

**重启**（悬停提示：重启 DSH · 快捷键 Ctrl+F5）

![侧栏重启按钮及提示（含快捷键 Ctrl+F5）](docs/screenshots/sidebar-restart.png)

**重启的红色确认键**：点第一下「重启」会弹出它，再点这个红色按钮才真的重启（Esc / 移开 / 5 秒不动都会收起）。

![点击重启后弹出的红色确认键](docs/screenshots/sidebar-restart-confirm.png)

## 图标

插件列表中的图标是 36×36 的纯矢量 SVG（`assets/icon.svg`，透明底，约 35 KiB，低于 DSH 的
256 KiB 上限）：

![插件列表图标](assets/icon.svg)

沿用了原图的黄 → 绿 → 青 → 浅蓝暖冷色阶，右下端点以一小段深蓝起笔，随后是较长的中蓝/青色段；
图形保持小一版大小，右侧开口适度加大。来源与旧版差异见 [CREDITS.md](CREDITS.md)。

## 安装

```
dsh plugin --profile desktop add @spokatom/dsh-better-reload
```

本地开发用 `dsh plugin --profile desktop add link:<这个目录的绝对路径>`。

装完**重启一次应用**（这一次得手动），之后刷新与重启都在界面上了。

## 安全 / 进程边界

- 接口只监听本机：`/dsh-better-reload/{restart,reload,settings,state}`，都是 exact 路由；
  写操作要 POST 并过同源检查（`Origin` / `Sec-Fetch-Site`）。
- 重启助手**不再按 exe 名字清扫进程**。启动前先记录本应用进程树（pid + 创建时间），
  主进程退出后只清理仍然存活且创建时间匹配的已记录成员——另一实例的同名进程
  （同时开着的另一个 DSH / DeskMate）不会被误杀。
- 重启前先校验：`MainPid` 的镜像路径 == 传入的 exe、HostPid 是 MainPid 的子进程，
  否则中止（防 PID 复用）。
- 正常情况下先优雅关闭（给主窗口发 `WM_QUERYENDSESSION` → `WM_ENDSESSION` → `WM_CLOSE`），
  8 秒超时才回退为按 PID 强杀。
- 启动新实例前会剥掉 `ELECTRON_RUN_AS_NODE` 等变量（否则 Electron 秒退、没有窗口）。

## 日志与排查

- 重启日志：`%TEMP%\dsh-better-reload.log`（每步带耗时；失败时会追加新实例退出码 / 事件日志错误）。
- 设置文件：`$DSH_HOME\dsh-better-reload.json`。
- 设置页底部也显示日志路径。

## 开发

```bash
node test/host-smoke.mjs      # 宿主半身：路由 / 方法 / 来源 / 重载 / 设置 / state
node test/client-smoke.mjs    # 客户端：按钮挂载、点按、确认、面板
node test/web-gate.mjs        # 路由守卫
```

测试按仓库内 DOM 桩模拟，不需要真实 DSH。

## License

Apache-2.0（见 [LICENSE](LICENSE)）。

Modified from dsh-restart-refresh 0.6.4 (MIT, Copyright (c) 2026 G-TY)：本项目的
`index.js`、`client.js`、`docs/DETAIL.md` 改写自该项目；`assets/icon-180.png` 为原样复制；
`assets/icon.svg` 自 1.0.4 起为本项目按用户提供图稿重绘的新图标（旧版曾改写自上游图标）。
来源、基线 commit 与改动见 [CREDITS.md](CREDITS.md)。
第三方许可原文（dsh-restart-refresh 与 DeepSeek Harness 图标素材，均为 MIT）见
[NOTICE.md](NOTICE.md)。
