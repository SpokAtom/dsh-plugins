# Changelog

## 1.0.4

插件列表图标换成按用户提供图稿重绘的 36×36 纯矢量 SVG（无功能改动）：

- `assets/icon.svg`：透明底，约 35 KiB；黄 → 绿 → 青 → 浅蓝的原图色阶，右下端点以一小段
  深蓝起笔；图形恢复小一版构图，保留加大的右侧开口。
- README 增加「图标」一节；CREDITS 记录 1.0.4 起的图标来源（旧版为上游 `icon.svg` 的改写，
  许可原文仍保留在 NOTICE）；DETAIL 补充图标尺寸与 Host 元数据缓存说明。
- 版本 1.0.3 → 1.0.4（图标与文档也是发布输入）。

## 1.0.3

- 悬停提示的最后一行加上当前生效的快捷键（如 `F5` / `Ctrl+F5`），取自 DSH 的 `shortcuts`
  服务 catalog；在「设置 → 快捷键」改键位后提示会跟着变；没有快捷键时不显示。
- 刷新与重启的图标对调：刷新用原来的双环绕箭头，重启用原来的 DSH 原生
  `refresh-outline` 环形箭头。
- README 的截图更新（提示里带快捷键、图标为对调后的样子）。

## 1.0.2

功能按钮截图（无功能改动）：

- README 新增「截图」小节：侧栏刷新、重启按钮的悬停提示，以及重启后弹出的红色确认键
  （DSH 0.3.0-rc.3 / Windows 实机截取，截图里的侧栏与当前界面一致）。
- `docs/screenshots/` 新增 `sidebar-refresh.png`、`sidebar-restart.png`、
  `sidebar-restart-confirm.png`，`screenshots.json` 填入这三条相对路径（1–8 张）。
- 版本 1.0.2（截图/文档也是发布输入，按仓库构建门禁需提高版本）。

## 1.0.1

许可与归属材料合规修正（无功能改动）：

- 新增 `NOTICE.md`：原样保留 dsh-restart-refresh 0.6.4 的 MIT LICENSE 原文
  （Copyright (c) 2026 G-TY），以及 DeepSeek Harness 图标素材
  （`@deepseek-ai/dsh-client-ui-primitives` 的 `refresh-outline`）的 MIT 许可原文
  （Copyright (c) 2026 DeepSeek），并注明来源与基线 commit。
- `CREDITS.md` 按仓库 CREDITS 模板重写：补上游 URL、基线 commit
  （`0b30b377e7c3d30e0cc5eac6e6c50df48d9780f8`）、许可证、复用文件与我方修改清单；
  不再转抄 MIT 原文，改为指向 `NOTICE.md`。
- `README.md`、`index.js`、`client.js`、`docs/DETAIL.md`、`assets/icon.svg` 加
  `Modified from dsh-restart-refresh 0.6.4` 修改声明。
- `package.json` 的 `files` 加入 `NOTICE.md`。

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
