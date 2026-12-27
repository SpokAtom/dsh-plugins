# CREDITS

`dsh-better-reload` 以 Apache-2.0 发布（见 `LICENSE`）。以下列出所复用第三方作品的来源、
基线、许可与改动。第三方许可原文独立保存在 `NOTICE.md`，本文件不转抄。

## dsh-restart-refresh 0.6.4

- 上游：https://github.com/G-TY/dsh-restart-refresh
- 基线 commit：0b30b377e7c3d30e0cc5eac6e6c50df48d9780f8
- 许可证：MIT（Copyright (c) 2026 G-TY，原文见 `NOTICE.md`）
- 复用文件：
  - `assets/icon-180.png`：原样复制
  - `assets/icon.svg`：1.0.3 及以前版本改写自上游根目录的 `icon.svg`（移入 `assets/`）；
    1.0.4 起换成本项目单独重绘的图标，见「插件图标」一节
  - `index.js`：改写自上游 `index.js`
  - `client.js`：改写自上游 `client.js`
  - `docs/DETAIL.md`：改写自上游 `docs/DETAIL.md`
- 我方修改：
  - 更名 `dsh-better-reload` 并改为自包含；去掉「退出」按钮与对话头部刷新槽位，侧栏只保留
    **刷新** + **重启** 两个图标；
  - 图标按 DSH 产品图标规范：DSH 原生 `refresh-outline`（环形箭头）与自绘的双环绕箭头；
    1.0.3 起两者对调 —— 刷新用双环绕箭头，重启用 `refresh-outline`；
  - 重启助手不再按 exe 名清扫进程：启动前快照本应用进程树（pid + CreationDate），主进程退出后
    只清理仍存活且创建时间匹配的已记录成员；成功判定看本次启动的进程本身；并校验
    MainPid 的镜像路径与 HostPid 的父子关系，防 PID 复用；
  - 增加快捷键（DSH `shortcuts` 服务：F5 刷新、Ctrl/Cmd+F5 重启，可在设置改键位）、
    同名旧模块残留时的按钮去重（window owner token）、`/reload` 返回 `pending` 时的
    重启提示、设置页与确认卡文案；
  - 以 Apache-2.0 发布本项目；上游 MIT 原文已移到独立的 `NOTICE.md`（1.0.1 起）。

## DeepSeek Harness product icon artwork

- 来源：`@deepseek-ai/dsh-client-ui-primitives` 0.3.0-rc.3，`src/client/icons/artwork.ts`，
  字形 `refresh-outline`
- 许可证：MIT（Copyright (c) 2026 DeepSeek，原文见 `NOTICE.md`）
- 复用：`client.js` 中 `ICON_RESTART` 的两条 SVG path（原样取用；1.0.3 起对调到重启按钮）
- 我方修改：无。刷新的双环绕箭头 `ICON_REFRESH` 为本项目自绘，不来自该来源。

## 插件图标（assets/icon.svg）

- 1.0.4 起：由本项目按用户提供的图稿重绘为 36×36 纯矢量 SVG（透明底，非位图嵌入），
  不来自上述第三方来源。
- 1.0.3 及以前：改写自 dsh-restart-refresh 的 `icon.svg`（MIT，见上）。

## 仅思路参考（无代码复用）

无。
