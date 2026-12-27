# dsh-think-out

**思考过程展开**

![dsh-think-out 预览](docs/screenshot-1.png)

模型输出思考时**自动展开**原生思考块，思考结束后**自动折回**——不用再手动点。
只要你点击、悬停或聚焦了思考块，它就**不再自动收起**。
**没有开关按钮**，**没有面板内滚动条**。

[English](README.md)

基于 [yezitotempeace/dsh-auto-think](https://github.com/yezitotempeace/dsh-auto-think) 0.1.2（MIT）改写：
保留自动展开/折叠、手动优先与过渡动画，去掉左侧栏开关和开关状态。

## 行为

| 场景 | 行为 |
| --- | --- |
| 思考块开始流式输出（`data-state="running"`）且折叠 | 自动展开（每个块只展开一次） |
| 思考结束（`data-state="ok"`）后约 350ms | 自动折回 |
| 你点击、悬停或聚焦了思考块 | 视为你在看，保持展开、不再自动折回 |
| 你中途手动收起 | 不会被抢着再展开 |
| 你自己点开的块 | 结束后保持展开，不折叠 |
| 历史里已结束的块 | 不碰 |
| 手动点开 / 手动收起 | 同样有高度+透明度过渡动画 |
| 系统「减少动态效果」 | 跳过动画，瞬间切换 |

展开后的思考正文不设高度上限，也不创建内部滚动容器，随对话页面自然滚动。

## 显示前提

插件只展开 DSH 原生的「思考」行。桌面端「工作步骤展示」默认是「标准」，过程组会折叠，
可能看不到思考行；请在设置中把 **工作步骤展示** 改为 **详细**（或手动展开本轮过程组）。
插件不会修改这个设置。

## 兼容性

- DSH `>=0.2.1-rc.1 <0.4.0-0`
- Web 客户端（DSH 桌面端 / DeskMate 内置 DSH 均可）

## 安装

```sh
dsh plugin --profile desktop add @spokatom/dsh-think-out
```

本地开发可用 `link:` 或构建出的 `.tgz`。装好后重启应用生效。

不要与 `dsh-auto-think` 同时启用（行为重叠，且它带自己的开关状态）。

## 构建

```sh
npm pack --pack-destination <输出目录>
```

## 测试

```sh
node tests/smoke.test.mjs
```

## 许可

MIT；上游归属见 [CREDITS.md](CREDITS.md)。
