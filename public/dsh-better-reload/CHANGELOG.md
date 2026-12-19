# Changelog

## 1.0.0

首个公开发布版本：npm `@spokatom/dsh-better-reload`，Apache-2.0，自包含。
以 dsh-restart-refresh 0.6.4（MIT）为起点改写（原许可与署名见 CREDITS.md）：

- 改名 `dsh-better-reload`；路由前缀 `/dsh-better-reload`；设置文件 `dsh-better-reload.json`；
  日志 `%TEMP%\dsh-better-reload.log`。
- 侧栏标志旁两个图标：**刷新** + **重启**，去掉「退出」。
  刷新 = `hmr.reconcileProfile()` 重载插件 + 重建页面；重启 = 关闭并重新打开应用。
- 图标按 DSH 产品图标规范（16×16 viewBox、1px 描边、`currentColor`、`non-scaling-stroke`）：
  刷新用 DSH 原生 `refresh-outline` 字形；重启（DSH 图标集没有 reboot 字形）自绘双环绕箭头。
- 快捷键（走 DSH 的 `shortcuts` 服务，可在「设置 → 快捷键」改键位）：
  - 桌面 Windows / macOS：`F5` 刷新，`primary+F5`（Ctrl/Cmd+F5）重启（弹确认框）。
  - Web Windows / macOS：默认换到白名单允许的 `primary+alt+F5` 与 `primary+alt+shift+F5`。
  - Linux 两端不给默认（DSH 不允许无修饰 F5 / 白名单组合限制），可在设置里自行绑定。
  - 用 `ctx.inject(['shortcuts'], …)` 等快捷键服务就绪后再注册：本插件是 `immediately` 行，
    apply 时该服务可能还没注册；服务不存在时只是没有快捷键。
  - 默认键位已核对 DSH 0.3 的默认快捷键表与桌面主菜单 accelerator；并满足
    `bindingIssue` / `isWebBindingAllowed` 的默认值校验（不合规的 default 会让 register 抛错）。
- 重启助手不再按 exe 名字清扫进程：启动前记录本应用进程树（pid + 创建时间），
  之后只清理仍存活且创建时间匹配的已记录成员；启动成功判定改为检查本次启动的进程本身。
  另一实例的同名 DSH / DeskMate 进程不会被误杀。
- `engines.dsh` 同时覆盖 DSH 0.2.2-rc.5（DeskMate 核心）与 0.3.0-rc.x。
