# CREDITS

`dsh-think-out` 以 MIT 发布（见 `LICENSE`）。以下列出所复用第三方作品的来源、基线、许可与改动。

## dsh-auto-think 0.1.2

- 上游：https://github.com/yezitotempeace/dsh-auto-think
- 基线 commit：63c59c5b4d49cc81f77dce31aa2779104cba980b
- 许可证：MIT（Copyright (c) 2026 yezitotempeace，原文保留在 `LICENSE`）
- 复用文件：
  - `client.js`：改写自上游 `client.js`
  - `index.js`：沿用上游的宿主空壳结构
  - `README.md`：部分说明沿用上游并改写
- 我方修改：
  - 改名 `dsh-think-out`（包名 `@spokatom/dsh-think-out`），模块 id 同步修改；
  - 去掉左侧栏开关按钮、开关状态（`localStorage`）、相关 locale 字典、样式与插槽注册；
  - 自动展开/折叠与动画逻辑始终启用，不再读取开关状态；
  - 更新 `package.json` 的元数据、兼容范围与 `dsh.client.inject`；
  - 测试同步改为「无开关」版本。

## 仅思路参考（无代码复用）

无。
