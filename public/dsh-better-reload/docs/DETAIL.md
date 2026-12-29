# 实现细节

> Modified from dsh-restart-refresh 0.6.4 (MIT, Copyright (c) 2026 G-TY)；改写自上游
> `docs/DETAIL.md`。来源与改动见 `CREDITS.md`，第三方许可原文见 `NOTICE.md`。

两个动作分别解决两类「代码不生效」：

- **刷新**：Host 里跑着的插件模块只有换掉模块缓存/重新 apply 才会变。
  刷新走宿主自己的 `hmr` 服务：`hmr.runExclusive(() => hmr.reconcileProfile([]))`，
  它会重载文件有改动的条目，然后把改动发布到客户端模块图；前端随后重建页面。
  正在进行的回合、排队消息、草稿都在。
- **重启**：有些改动热重载换不掉（包映射变了、`restartReason`/`pending`、`package.json`
  改了、内置插件在 `app.asar` 里）。这时只能换整个进程。

## 为什么重启要靠外部助手

Electron 壳（主进程）没有给页面留下 restart 接口：`app.relaunch()` 只在主进程有，
渲染进程拿不到 `ipcRenderer`，正式版菜单里也没有「重启应用与 Host」这一项。
所以宿主半身落一个 PowerShell 助手到临时目录、用 `wscript.exe`（GUI 子系统，不闪命令框）
启动它，然后立刻返回。助手在宿主死后还活着，负责关闭应用并重新拉起它。

流程（`index.js` 里的 `HELPER`）：

1. 校验：`MainPid` 的镜像路径与传入的 `Exe` 相同、`HostPid` 是 `MainPid` 的子进程、
   可执行文件存在；否则中止（防 PID 复用 / 防误杀）。
2. **先记录进程树**：从 `MainPid` 往下递归记录每个子进程的 `pid + CreationDate`。
3. 正常关闭：给主进程的每个窗口发 `WM_QUERYENDSESSION` → `WM_ENDSESSION` → `WM_CLOSE`。
   Electron 在收到 session-end 消息后才会放行关闭（否则只是最小化到托盘），这样走它自己的
   退出路径，不触发强杀的系统提示音。最多等 8 秒，超时才按 `HostPid`/`MainPid` 强杀。
4. `Stop-Recorded`：只清理**第 2 步记下的**、仍然存活且创建时间匹配的成员。
   **不按镜像名搜进程**——另一实例同名 exe 不会被误杀；pid 被复用也不会误杀。
5. 重新拉起：`Start-Process -FilePath $Exe -WorkingDirectory $Cwd -PassThru`，轮询本次
   `$proc` 自己最多 8×400ms 确认没有立刻退出（单实例锁没释放时新实例会秒退，可重试）；
   失败重试最多 10 轮；最后 `explorer.exe $Exe` 兜底，再按「同镜像路径 + 创建时间 ≥ 起始时间」
   确认新实例。
6. 启动前剥掉 `ELECTRON_RUN_AS_NODE` / `ELECTRON_NO_ATTACH_CONSOLE`（这些变量会让 Electron
   按 Node 模式运行：秒退、退出码 0、不建窗口）。
7. 日志：`%TEMP%\dsh-better-reload.log`；设置：`$DSH_HOME\dsh-better-reload.json`。

## 路由

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/dsh-better-reload/state` | 版本、是否桌面端、hmr 是否可用、设置 |
| POST | `/dsh-better-reload/restart` | 启动重启助手，返回 `{ok, mode, mainPid, hostPid, exe, log}` |
| POST | `/dsh-better-reload/reload` | `reconcileProfile([])`；返回 `warnings/pending/restartReason` |
| GET/POST | `/dsh-better-reload/settings` | 读取 / 更新设置（`confirmRestart`、`confirmReload`、`rebuildAfterReload`） |

所有写操作过 `Origin` / `Sec-Fetch-Site` 同源检查；没有 `/quit` 路由。

## 前端

- 侧栏标志（`[class*="logoRow"]`）旁两个图标是 DOM 注入（官方在该行没有可用槽位），
  每 1.5 秒检查并在 React 重画后补回。刷新 + 重启，没有退出。
- 设置页用 `settings.section` 槽位注册。

## 图标与元数据缓存

- 插件列表图标是 `assets/icon.svg`（36×36 纯矢量，透明底；`package.json` 的 `icon` 与
  `exports["./icon"]` 都指向它）。DSH 原生插件图标使用 `width/height 36`、
  `viewBox="0 0 36 36"`；插件管理卡片按 36px 渲染（48px 框），行内按 30px 渲染（40px 框）。
  图标文件不超过 256 KiB，支持 SVG / PNG / JPEG / WebP，图片须自包含。
- 缓存：`dsh-plugin-manager` 把读取到的插件元数据（含图标的 data URL）缓存在 `metas` Map。
  只替换磁盘上的图标文件，运行中的界面不会立刻刷新；需要执行一次插件管理操作（例如把
  本插件以 `enabled=true` 重新设置）或重载 Host 才会重新读取。单纯刷新页面不会更新图标。
- 当前图标的色阶：黄 → 绿 → 青 → 浅蓝；右下圆头端点以短深蓝起笔，随后是较长的中蓝/青色段。
  1.0.4 之前的图标为上游 `icon.svg` 的改写版，来源见 `CREDITS.md`。
